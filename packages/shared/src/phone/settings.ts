import './marker'
import type { Backend } from '../backend'
import type { PlateSet, User, UserSettings, UserSettingsPatch } from '../types'
import customExerciseTaxonomy from '../utils/customExerciseTaxonomy.json'
import { checkFields, hasControl, length, refusal, type Violation } from './errors'
import type { PhoneContext } from './context'

// The person and their settings. The rules are the server's (stores.CheckSettings and the tags of
// models.UpdateSettingsRequest); the defaults too, but for the four targets: a new phone has chosen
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
  less_motion: false,
})

const TARGETS = ['calorie_target', 'protein_target', 'carb_target', 'fat_target'] as const
const KEPT = [
  'weight_unit', ...TARGETS, 'timezone', 'display_name', 'goal', 'experience', 'days_per_week',
  'equipment', 'plates_lbs', 'plates_kg', 'food_hidden', 'less_motion',
] as const
const OPTIONS = {
  weight_unit: ['lbs', 'kg'],
  goal: ['', 'build_muscle', 'get_stronger', 'lose_weight', 'stay_consistent'],
  experience: ['', 'new', 'some', 'experienced'],
} as const

const MAX_DISPLAY_NAME = 60
const MAX_EQUIPMENT = 12

const knownZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const plateViolations = (set: PlateSet): Violation[] => {
  const { sizes } = set
  const out: Violation[] = []
  if (!(set.bar >= 0)) out.push({ code: 'BELOW_MINIMUM', params: { field: 'bar', min: 0 } })
  if (set.bar > 200) out.push({ code: 'ABOVE_MAXIMUM', params: { field: 'bar', max: 200 } })
  if (sizes.length > 20) out.push({ code: 'TOO_MANY_ITEMS', params: { field: 'sizes', max: 20 } })
  if (sizes.some((s) => !(s > 0))) out.push({ code: 'NOT_ABOVE_MINIMUM', params: { field: 'sizes', min: 0 } })
  if (sizes.some((s) => s > 200)) out.push({ code: 'ABOVE_MAXIMUM', params: { field: 'sizes', max: 200 } })
  return out
}

function checked(patch: UserSettingsPatch): Partial<UserSettings> {
  // Read as it would arrive at a server: a number that is none (NaN) is null on the way there, and
  // absent and null both mean "leave it".
  const body = JSON.parse(JSON.stringify(patch)) as UserSettingsPatch
  const sent = Object.fromEntries(KEPT.filter((k) => body[k] !== undefined && body[k] !== null).map((k) => [k, body[k]])) as Partial<UserSettings>
  // Whole numbers on the server, where a fraction is refused before any other rule is asked.
  for (const field of [...TARGETS, 'days_per_week'] as const) {
    if (sent[field] !== undefined && !Number.isInteger(sent[field])) throw refusal('NOT_A_NUMBER', { field })
  }
  for (const key of ['plates_lbs', 'plates_kg'] as const) {
    const set = sent[key]
    if (set) sent[key] = { bar: set.bar ?? 0, sizes: (set.sizes ?? []).map((size) => size ?? 0) }
  }
  if (sent.display_name !== undefined) {
    sent.display_name = sent.display_name.trim()
    if (hasControl(sent.display_name)) throw refusal('DISPLAY_NAME_CONTROL_CHARS')
  }
  const broken: Violation[] = []
  for (const [field, options] of Object.entries(OPTIONS)) {
    const value = sent[field as keyof typeof OPTIONS]
    if (value !== undefined && !(options as readonly string[]).includes(value)) {
      broken.push({ code: 'NOT_AN_OPTION', params: { field, options: options.filter(Boolean).join(', ') } })
    }
  }
  for (const field of [...TARGETS, 'days_per_week'] as const) {
    if ((sent[field] ?? 0) < 0) broken.push({ code: 'BELOW_MINIMUM', params: { field, min: 0 } })
  }
  if ((sent.days_per_week ?? 0) > 7) broken.push({ code: 'ABOVE_MAXIMUM', params: { field: 'days_per_week', max: 7 } })
  if (length(sent.display_name ?? '') > MAX_DISPLAY_NAME) {
    broken.push({ code: 'TOO_LONG', params: { field: 'display_name', max: MAX_DISPLAY_NAME } })
  }
  if (sent.plates_lbs) broken.push(...plateViolations(sent.plates_lbs))
  if (sent.plates_kg) broken.push(...plateViolations(sent.plates_kg))
  checkFields(broken)
  if (sent.equipment) {
    const list = sent.equipment
    const known = list.length <= MAX_EQUIPMENT && new Set(list).size === list.length && list.every((e) => customExerciseTaxonomy.equipment.includes(e))
    if (!known) throw refusal('INVALID_TAXONOMY', { field: 'equipment' })
  }
  if (sent.timezone !== undefined) {
    if (sent.timezone === '') throw refusal('TIMEZONE_EMPTY')
    if (!knownZone(sent.timezone)) throw refusal('UNKNOWN_TIMEZONE', { timezone: sent.timezone })
  }
  // Kept as the server keeps them: largest first, each size once.
  for (const key of ['plates_lbs', 'plates_kg'] as const) {
    const set = sent[key]
    if (set) sent[key] = { bar: set.bar, sizes: [...new Set(set.sizes)].sort((a, b) => b - a) }
  }
  return sent
}

export function userApi(ctx: PhoneContext): Pick<Backend['userAPI'], 'me' | 'getSettings' | 'updateSettings'> {
  return {
    me: () => ctx.read(async (tx) => userOf((await tx.meta('created_at'))!)),
    getSettings: () => ctx.read(async (tx) => ({ ...defaults(), ...(await tx.list<Partial<UserSettings>>('settings'))[0]?.body })),
    updateSettings: async (data) => {
      const sent = checked(data)
      return ctx.write(async (tx) => {
        const [held] = await tx.list<UserSettings>('settings')
        const next: UserSettings = { ...defaults(), ...held?.body, ...sent }
        // The phone stamps the moment, once; nobody sends one.
        if (data.onboarding_done && !next.onboarded_at) next.onboarded_at = ctx.now().toISOString()
        await tx.put({ kind: 'settings', uid: held?.uid, body: next })
        return next
      })
    },
  }
}
