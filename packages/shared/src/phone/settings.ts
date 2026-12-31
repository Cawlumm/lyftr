import './marker'
import type { Backend } from '../backend'
import type { User, UserSettings, UserSettingsPatch } from '../types'
import { refusal, refuseAs } from './errors'
import { normaliseSettings, settingsRefusal } from './limits'
import type { PhoneContext } from './context'
import { keepPlannedNumbers } from './weeks'
import { dateToDay } from '../utils/dateUtils'

// The person and their settings. The rules are the server's (limits.ts); the defaults too, but for the four targets: a new phone has chosen
// none, and zero says so.

export const PHONE_USER_ID = 1

export const userOf = (createdAt: string): User => ({ id: PHONE_USER_ID, email: '', is_admin: false, created_at: createdAt })

const defaults = (): UserSettings => ({
  user_id: PHONE_USER_ID,
  weight_unit: 'lbs',
  calorie_target: 0,
  protein_target: 0,
  carb_target: 0,
  fat_target: 0,
  timezone: 'UTC',
  display_name: '',
  onboarded_at: null,
  goal: '',
  days_per_week: 0,
  experience: '',
  equipment: [],
  plates_lbs: { bar: 45, sizes: [45, 35, 25, 10, 5, 2.5] },
  plates_kg: { bar: 20, sizes: [25, 20, 15, 10, 5, 2.5, 1.25] },
  food_hidden: false,
  weight_hidden: false,
  less_motion: false,
})

const WHOLE = ['calorie_target', 'protein_target', 'carb_target', 'fat_target', 'days_per_week'] as const
const KEPT = [
  ...WHOLE, 'weight_unit', 'distance_unit', 'timezone', 'display_name', 'goal', 'experience',
  'equipment', 'plates_lbs', 'plates_kg', 'food_hidden', 'weight_hidden', 'less_motion', 'targets_chosen',
] as const

const knownDistance = (unit: unknown): unit is 'km' | 'mi' => unit === 'km' || unit === 'mi'

// A new phone starts on miles, as a new server row does. A stored phone from before
// distance_unit pairs it with the weight unit, as the server's migration does.
const readSettings = (body?: Partial<UserSettings>): UserSettings => {
  const next = { ...defaults(), ...body }
  if (knownDistance(body?.distance_unit)) return { ...next, distance_unit: body.distance_unit }
  if (!body) return { ...next, distance_unit: 'mi' }
  return { ...next, distance_unit: next.weight_unit === 'kg' ? 'km' : 'mi' }
}

const nextSettings = (held: Partial<UserSettings> | undefined, sent: Partial<UserSettings>): UserSettings => {
  const next = { ...defaults(), ...held, ...sent }
  if (knownDistance(sent.distance_unit)) return { ...next, distance_unit: sent.distance_unit }
  if (knownDistance(held?.distance_unit)) return { ...next, distance_unit: held.distance_unit }
  if (!held) return { ...next, distance_unit: 'mi' }
  return { ...next, distance_unit: next.weight_unit === 'kg' ? 'km' : 'mi' }
}

export function checkedSettings(patch: UserSettingsPatch): Partial<UserSettings> {
  // Read as it would arrive at a server: a number that is none (NaN) is null on the way there, and
  // absent and null both mean "leave it".
  const body = JSON.parse(JSON.stringify(patch)) as Record<string, unknown>
  // Whole numbers on the server, where a fraction is refused before any other rule is asked.
  for (const field of WHOLE) {
    if (body[field] != null && !Number.isInteger(body[field])) throw refusal('NOT_A_NUMBER', { field })
  }
  refuseAs(settingsRefusal(body))
  const stored = normaliseSettings(body)
  const sent = Object.fromEntries(KEPT.filter((k) => stored[k] != null).map((k) => [k, stored[k]])) as Partial<UserSettings>
  // As the server does: saving any target is choosing.
  if (['calorie_target', 'protein_target', 'carb_target', 'fat_target'].some((k) => k in sent)) sent.targets_chosen = true
  // Kept as the server keeps plates: largest first, each size once.
  for (const key of ['plates_lbs', 'plates_kg'] as const) {
    const set = sent[key]
    if (set) sent[key] = { bar: set.bar ?? 0, sizes: [...new Set(set.sizes ?? [])].sort((a, b) => b - a) }
  }
  return sent
}

export function userApi(ctx: PhoneContext): Pick<Backend['userAPI'], 'me' | 'getSettings' | 'updateSettings'> {
  return {
    me: () => ctx.read(async (tx) => userOf((await tx.meta('created_at'))!)),
    getSettings: () => ctx.read(async (tx) => readSettings((await tx.list<Partial<UserSettings>>('settings'))[0]?.body)),
    updateSettings: async (data) => {
      const sent = checkedSettings(data)
      return ctx.write(async (tx) => {
        const [held] = await tx.list<UserSettings>('settings')
        const next: UserSettings = nextSettings(held?.body, sent)
        // The phone stamps the moment, once; nobody sends one.
        if (data.onboarding_done && !next.onboarded_at) next.onboarded_at = ctx.now().toISOString()
        // Where this phone is, noted by the app itself: no edit, or a phone abroad would send its older
        // settings over the ones changed on another.
        const chosen = Object.keys(sent).some((key) => key !== 'timezone') || next.onboarded_at !== (held?.body.onboarded_at ?? null)
        if (!chosen && held) await tx.refit(held.uid, { ...held.body, timezone: next.timezone })
        else if (!chosen) await tx.derive({ kind: 'settings', body: next })
        else await tx.put({ kind: 'settings', uid: held?.uid, body: next })
        if (sent.days_per_week) await keepPlannedNumbers(tx, held?.body.days_per_week, sent.days_per_week, dateToDay(ctx.now()))
        return next
      })
    },
  }
}
