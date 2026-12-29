import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter, STORAGE_KEYS } from '../storage'
import { outboxVerdict, type LyftrClient } from '../client'
import { isRecord } from './workoutSession'

// Client-only pref keys (device storage, not server-side).
const LAYOUT_KEY = 'lyftr_workout_layout'
const REST_ON_KEY = 'lyftr_rest_enabled'
const REST_SEC_KEY = 'lyftr_rest_seconds'

type ClientPrefs = Pick<types.UserSettings, 'workout_layout' | 'rest_enabled' | 'rest_seconds_default'>

// Client-only prefs — re-applied over any backend fetch so a settings GET/PUT never
// clobbers them.
async function clientPrefs(storage: StorageAdapter): Promise<ClientPrefs> {
  // Storage that cannot be read costs the preference, not the settings read that follows.
  const get = (key: string) => storage.get(key).catch(() => null)
  const [layout, restOn, restSec] = await Promise.all([get(LAYOUT_KEY), get(REST_ON_KEY), get(REST_SEC_KEY)])
  return {
    // One set at a time unless the list was picked: only a person's own tap stores a value.
    workout_layout: layout === 'list' ? 'list' : 'gym',
    rest_enabled: restOn !== 'false', // default on
    rest_seconds_default: Number(restSec) || 90,
  }
}

const BASE_DEFAULTS: types.UserSettings = {
  user_id: 0,
  weight_unit: 'lbs',
  calorie_target: 2000,
  protein_target: 150,
  carb_target: 250,
  fat_target: 65,
  workout_layout: 'gym',
  rest_enabled: true,
  rest_seconds_default: 90,
  timezone: 'UTC',
  display_name: '',
  plates_lbs: { bar: 45, sizes: [45, 35, 25, 10, 5, 2.5] },
  plates_kg: { bar: 20, sizes: [25, 20, 15, 10, 5, 2.5, 1.25] },
  food_hidden: false,
  less_motion: false,
}

// Whether these are targets a person set. A new account is given the defaults, so numbers equal to
// them are nobody's choice.
export const hasOwnTargets = (s: types.UserSettings): boolean =>
  s.calorie_target !== BASE_DEFAULTS.calorie_target || s.protein_target !== BASE_DEFAULTS.protein_target ||
  s.carb_target !== BASE_DEFAULTS.carb_target || s.fat_target !== BASE_DEFAULTS.fat_target

const TARGETS = ['calorie_target', 'protein_target', 'carb_target', 'fat_target'] as const

/** The targets a person chose, the one rule Home, the food pages and Settings read: none for the numbers
 *  a new account is handed, and a zero is none. A phone starts with four zeros (`onPhone`), so there the
 *  account's numbers were typed. A server stores typed and handed alike. */
export const chosenTargets = (s: types.UserSettings, onPhone = false): Partial<Record<typeof TARGETS[number], number>> =>
  onPhone || hasOwnTargets(s) ? Object.fromEntries(TARGETS.filter((k) => s[k]).map((k) => [k, s[k]])) : {}

// The last settings the server confirmed, kept on the phone so a start on a slow or dead network
// stands on the person's own values and not on the defaults.
// They are held per account and server under one key, so sign-out takes all of them.
const COPY_KEY = 'lyftr_settings_copy'
const slot = (o: types.SessionOwner) => `${o.user_id}@${o.server_url}`
const readCopies = (raw: string | null): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(raw ?? '{}')
    return isRecord(v) ? v : {}
  } catch {
    return {}
  }
}
// Onboarding finished on this phone and not yet saved: one record per account, kept through sign-out.
export const onboardingPendingKey = (o: types.SessionOwner) => `lyftr_onboarding_pending:${slot(o)}`

type Unit = types.UserSettings['weight_unit']
type Fields = Partial<types.UserSettings>
interface Pending { owner: types.SessionOwner; answers: Fields }

const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isText = (v: unknown) => typeof v === 'string'
const isUnit = (v: unknown): v is Unit => v === 'kg' || v === 'lbs'
const isFlag = (v: unknown) => typeof v === 'boolean'
const isPlates = (v: unknown) => isRecord(v) && isNumber(v.bar) && Array.isArray(v.sizes) && v.sizes.every(isNumber)
// The server's fields, each taken from storage only when it is what this version expects.
const STORED: Record<string, (v: unknown) => boolean> = {
  user_id: isNumber,
  weight_unit: isUnit,
  calorie_target: isNumber,
  protein_target: isNumber,
  carb_target: isNumber,
  fat_target: isNumber,
  timezone: isText,
  display_name: isText,
  goal: isText,
  experience: isText,
  days_per_week: isNumber,
  equipment: (v) => Array.isArray(v) && v.every(isText),
  onboarded_at: (v) => v === null || isText(v),
  plates_lbs: isPlates,
  plates_kg: isPlates,
  food_hidden: isFlag,
  less_motion: isFlag,
}
// Fields an older server does not know: an answer without one says nothing about it, so what the
// phone holds (its stored copy, else the default) stays.
const SYNCED = ['plates_lbs', 'plates_kg', 'food_hidden', 'less_motion']
const ANSWERS = ['goal', 'days_per_week', 'experience', 'equipment', 'weight_unit']
const readFields = (from: unknown, keys: string[] = Object.keys(STORED)): Fields =>
  isRecord(from) ? (Object.fromEntries(keys.filter((k) => STORED[k](from[k])).map((k) => [k, from[k]])) as Fields) : {}

// What storage holds, when it is this account's. Anything else reads as nothing.
const owned = (v: unknown, owner: types.SessionOwner): Record<string, unknown> | null =>
  isRecord(v) && isRecord(v.owner) && v.owner.user_id === owner.user_id && v.owner.server_url === owner.server_url ? v : null
const parsed = (raw: string | null): unknown => {
  try {
    return JSON.parse(raw ?? 'null')
  } catch {
    return null
  }
}

// Whether the weight unit is the account's own (read, stored, or answered when asked), and not the
// default a failed or unfinished read leaves standing. A weight is only typed once this is true.
export const unitKnown = (s: Pick<SettingsStore, 'loaded' | 'loadFailed' | 'assumedUnit'>): boolean =>
  (s.loaded && !s.loadFailed) || s.assumedUnit !== null

export interface SettingsStore {
  settings: types.UserSettings
  loaded: boolean
  // True when `loaded` is standing on DEFAULTS because the read failed, not on the
  // user's own settings. The distinction is not cosmetic: a screen that offers to
  // save while this is true will write the defaults over whatever the server still
  // holds — a failed read plus one ordinary click, and the targets are gone.
  loadFailed: boolean
  // Whether the FIRST load of this signed-in user's settings found them not yet onboarded.
  // null until that load settles; fixed after it (a failed first load is false), cleared by
  // reset(). The route gate reads this, so a later refetch that finally succeeds cannot pull
  // someone out of the tabs into onboarding mid-session.
  onboardingGate: boolean | null
  // Dev tool, in memory only: replay onboarding for an already onboarded account. The app's gate
  // honours it only when `__DEV__`; finishing onboarding and reset() clear it.
  debugReplayOnboarding: boolean
  setDebugReplayOnboarding: (on: boolean) => void
  // The unit the person said they lift in (or chose in onboarding), while no read has given the
  // account's own. Kept on the phone, never sent as a setting.
  assumedUnit: Unit | null
  assumeUnit: (unit: Unit) => void
  // The stored copy says onboarding is still to come, and another device may have finished it
  // since: it waits for the read, or for `standOnCopy` once the wait has been long enough.
  heldBack: boolean
  standOnCopy: () => void
  // Onboarding was finished on this phone and the server has not taken it yet.
  onboardingPending: boolean
  // Keeps the answers on the phone and treats onboarding as done, with no network. False when the
  // phone could not store them; they are still sent while the app runs.
  finishOnboarding: (answers: types.UserSettingsPatch) => Promise<boolean>
  // Forgets the waiting answers, for an account that is being deleted.
  dropOnboarding: () => Promise<void>
  // What is still owed: the waiting onboarding goes out, and a read that failed, or has only been
  // answered from the stored copy, is tried again. Safe to call at any time.
  sync: () => Promise<void>
  // The app was pointed at another server with the same account signed in: nothing held from the
  // last one carries over. Stands on the new one's stored copy if there is one, and reads.
  changeServer: () => Promise<void>
  // They were changed on another phone: what is shown stays until the answer is there.
  reread: () => Promise<void>
  // Device-only prefs, no network. Call before first render.
  hydratePrefs: () => Promise<void>
  // Resolves at once when the store already stands on the account's own values, from a read or
  // from the stored copy; a copy is then checked against the server behind it.
  fetch: () => Promise<void>
  update: (patch: types.UserSettingsPatch) => Promise<void>
  setWorkoutLayout: (layout: 'list' | 'gym') => Promise<void>
  setRestEnabled: (on: boolean) => Promise<void>
  setRestSeconds: (secs: number) => Promise<void>
  reset: () => void
}

// Whether the signed-in account still has to go through onboarding. One selector, because
// three states look alike and only one of them may gate:
//  - not loaded yet: unknown, so no (the layout shows a loader instead of deciding);
//  - the read failed: `settings` is standing on defaults, and trapping someone behind a
//    flow because the network blinked is worse than skipping it once;
//  - `onboarded_at` absent: an instance older than onboarding never sends it, so there is
//    no flow to run. Only an explicit null means "this account has not onboarded".
//  - a later successful load never starts the flow: `gate` is what the first load found, and
//    only its `true` can gate. The account's own save (onboarded_at set) still ends it.
export function needsOnboarding(
  settings: types.UserSettings,
  loaded: boolean,
  loadFailed: boolean,
  gate: boolean | null = true,
): boolean {
  if (!loaded || loadFailed || gate !== true) return false
  return 'onboarded_at' in settings && settings.onboarded_at === null
}

// Reports the device's IANA zone, or null when it can't be determined. Injected
// per platform because the two runtimes disagree: browsers answer through Intl,
// but Hermes does not expose the device zone to JS at all (a polyfilled Intl
// reports "UTC" everywhere), so mobile has to ask the OS via expo-localization.
// Returning null is the honest answer when detection fails — the store then sends
// nothing and the server keeps whatever it has.
export type TimezoneDetector = () => string | null

export function createSettingsStore(
  client: LyftrClient,
  storage: StorageAdapter,
  detectTimezone?: TimezoneDetector,
  // Who is signed in and on which server. Without it nothing is kept on the phone.
  ownerOf?: () => types.SessionOwner | null,
) {
  // Push the device zone up if it differs from what the server has. Runs after
  // every settings fetch, which both apps already do on launch, so travel and a
  // moved device are picked up without any explicit "sync timezone" step.
  //
  // Failures are swallowed: a wrong timezone degrades the day boundaries, but a
  // throw here would break loading settings entirely, which is far worse.
  const syncTimezone = async (current: types.UserSettings) => {
    if (!detectTimezone) return current
    let detected: string | null = null
    try {
      detected = detectTimezone()
    } catch {
      return current
    }
    if (!detected || detected === current.timezone) return current
    try {
      return await client.userAPI.updateSettings({ timezone: detected })
    } catch {
      return current
    }
  }

  type Key = keyof types.UserSettings
  // Saves can overlap, and on a bad connection their answers come back late or out of order. So the
  // store knows, per field, what the server last confirmed (what a failed save falls back to) and
  // which save is the newest; only that one may change the field when it settles.
  let account = 0
  let saves = 0
  let confirmed: Partial<types.UserSettings> = {}
  const newest = new Map<string, number>()
  const sending = new Map<string, Promise<unknown>>()
  let reading: Promise<void> | null = null
  // Fields a save settled for while a read was out.
  const savedSince = new Set<string>()
  const pick = (from: Partial<types.UserSettings>, keys: string[]) =>
    Object.fromEntries(keys.filter((k) => k in from).map((k) => [k, from[k as Key]])) as Partial<types.UserSettings>

  // The last row the server confirmed: what the stored copy holds. Never an optimistic value.
  let server: Fields | null = null
  let pending: Pending | null = null
  // Standing on the stored copy, or on values a refusal left unsure: a read is still owed.
  let stale = false
  let restored = false
  let restoring: Promise<void> | null = null
  // The copy behind `heldBack`.
  let held: Fields | null = null
  // A tab left open while another signed in as someone else still names the first account, and its
  // requests carry the second's token: a row that is not this owner's is nobody's here.
  const foreign = (row: Fields) => {
    const owner = ownerOf?.()
    return !!owner && !!row.user_id && row.user_id !== owner.user_id
  }
  let sendingPending: Promise<void> | null = null
  // Storage writes in the order they were asked for, so an older one never lands last.
  let writing: Promise<unknown> = Promise.resolve()
  const write = (op: () => Promise<void>): Promise<boolean> => {
    const done = writing.then(op).then(() => true, () => false)
    writing = done
    return done
  }
  const savePending = () => {
    const record = pending
    return record ? write(() => storage.set(onboardingPendingKey(record.owner), JSON.stringify(record))) : Promise.resolve(false)
  }

  return create<SettingsStore>((set, get) => {
    const persist = () => {
      const owner = ownerOf?.()
      const unit = get().assumedUnit
      if (!owner || (!server && !unit)) return
      const value = { owner, ...(server ? { settings: readFields(server) } : {}), ...(unit ? { unit } : {}) }
      void write(async () => {
        const copies = readCopies(await storage.get(COPY_KEY))
        await storage.set(COPY_KEY, JSON.stringify({ ...copies, [slot(owner)]: value }))
      })
    }

    // Reads what the phone kept for this account, once per sign-in, before anything asks the server.
    const restore = (): Promise<void> => {
      const owner = ownerOf?.()
      if (!owner || restored) return Promise.resolve()
      if (restoring) return restoring
      const mine = account
      const run = async () => {
        await writing
        const [prefs, copy, record] = await Promise.all([clientPrefs(storage), storage.get(COPY_KEY), storage.get(onboardingPendingKey(owner))])
        if (mine !== account) return
        const waiting = owned(parsed(record), owner)
        if (waiting) pending ??= { owner, answers: readFields(waiting.answers, ANSWERS) }
        const kept = owned(readCopies(copy)[slot(owner)], owner)
        const fields = readFields(kept?.settings)
        set((state) => {
          const answers = pending?.answers ?? {}
          const sending = pick(state.settings, [...newest.keys()])
          const gate = { onboardingPending: !!pending, ...(pending ? { onboardingGate: false } : {}) }
          if (!state.loaded && !pending && fields.weight_unit && fields.onboarded_at === null) {
            server = fields
            held = fields
            return { settings: { ...state.settings, ...prefs }, heldBack: true }
          }
          // A copy without a unit is not one to stand on: the unit would be the default.
          if ((!state.loaded || state.loadFailed) && fields.weight_unit) {
            server = fields
            stale = true
            return {
              settings: { ...BASE_DEFAULTS, ...fields, ...prefs, ...answers, ...sending },
              loaded: true,
              loadFailed: false,
              assumedUnit: null,
              onboardingGate: state.onboardingGate ?? fields.onboarded_at === null,
              ...gate,
            }
          }
          const unit = answers.weight_unit ?? (isUnit(kept?.unit) ? kept.unit : null)
          return {
            settings: { ...state.settings, ...prefs, ...(unit ? { weight_unit: unit } : {}), ...answers, ...sending },
            assumedUnit: unit ?? state.assumedUnit,
            ...gate,
          }
        })
      }
      const current: Promise<void> = run()
        .catch(() => undefined)
        .then(() => {
          if (restoring !== current) return
          restoring = null
          restored = true
        })
      restoring = current
      return current
    }

    const read = (): Promise<void> => {
      // One read at a time, whoever asks: a second one that failed later would put a good load
      // back on defaults.
      if (reading) return reading
      const owner = account
      savedSince.clear()
      const run = async () => {
        const prefs = await clientPrefs(storage)
        try {
          const s = await client.userAPI.getSettings()
          if (owner !== account) return
          if (foreign(s)) throw new Error('settings of another account')
          stale = false
          held = null
          // What was saved since the read left is newer than what it brings.
          confirmed = { ...s, ...pick(confirmed, [...savedSince]) }
          server = { ...pick(server ?? {}, SYNCED), ...s, ...pick(server ?? {}, [...savedSince]) }
          // Render on what we already have, then reconcile the zone in the background.
          // Awaiting the PATCH would put a write on the critical path of loading
          // settings — on a stalled connection every screen that gates on `loaded`
          // waits for a socket timeout instead of showing data already in hand.
          set((state) => ({
            // Answers still waiting to be saved lie over what the server holds.
            settings: { ...pick(state.settings, SYNCED), ...s, ...prefs, ...pending?.answers, ...pick(state.settings, [...savedSince, ...newest.keys()]) },
            loaded: true,
            loadFailed: false,
            heldBack: false,
            assumedUnit: null,
            onboardingGate: state.onboardingGate ?? ('onboarded_at' in s && s.onboarded_at === null),
          }))
          persist()
          void syncTimezone(s).then((synced) => {
            // Only the timezone is written back. Splatting the whole response would
            // undo anything the user changed while the PATCH was in flight — flipping
            // to kg mid-sync would silently revert, because the response carries the
            // pre-edit values for every other field.
            if (synced !== s && owner === account && !foreign(synced)) {
              confirmed.timezone = synced.timezone
              server = { ...server, timezone: synced.timezone }
              set((state) => ({ settings: { ...state.settings, timezone: synced.timezone } }))
              persist()
            }
          })
        } catch {
          if (owner !== account) return
          // Standing on the stored copy: those are the person's own values, and the read is
          // still owed.
          if (get().loaded && !get().loadFailed) return
          // No answer to wait for: the copy held back is all there is.
          if (held) return get().standOnCopy()
          // Still `loaded`, because blocking every screen on a settings read would be
          // worse — but flagged, so a screen that can WRITE these values knows they are
          // substitutes rather than the user's.
          set((state) => ({ settings: { ...state.settings, ...prefs }, loaded: true, loadFailed: true, onboardingGate: state.onboardingGate ?? false }))
        }
      }
      const mine = run().finally(() => {
        if (reading === mine) reading = null
      })
      reading = mine
      return mine
    }

    // `waiting` marks the save of the pending onboarding answers themselves.
    const save = async (patch: types.UserSettingsPatch, waiting: boolean) => {
      // onboarding_done is a write-only instruction, not a field: the server answers it
      // with onboarded_at, and that response is what flips the route gate. Merging the
      // flag here would put a key in settings that no GET ever returns.
      const fields: Partial<types.UserSettings> = { ...patch }
      delete (fields as { onboarding_done?: boolean }).onboarding_done
      const keys = Object.keys(fields)
      const owner = account
      const id = ++saves
      const mine = () => keys.filter((k) => newest.get(k) === id)
      // A newer choice replaces the one still waiting to go out.
      const replaced = waiting || !pending ? {} : pick(pending.answers, keys)
      if (pending && Object.keys(replaced).length > 0) {
        pending = { ...pending, answers: Object.fromEntries(Object.entries(pending.answers).filter(([k]) => !(k in replaced))) }
        void savePending()
      }
      for (const k of keys) {
        // Its first save since the last answer: what is there now is what the server has.
        if (!newest.has(k) && !(k in confirmed)) Object.assign(confirmed, pick(get().settings, [k]))
        newest.set(k, id)
      }
      set((state) => ({ settings: { ...state.settings, ...fields } }))

      const send = async () => {
        if (owner !== account) throw new Error('signed out')
        return client.userAPI.updateSettings(patch)
      }
      // A field is never on its way twice, or the server could keep the older of the two.
      const earlier = keys.flatMap((k) => sending.get(k) ?? [])
      const answer = earlier.length > 0 ? Promise.all(earlier).then(send) : send()
      const settled = answer.then(() => undefined, () => undefined)
      for (const k of keys) sending.set(k, settled)

      try {
        const updated = await answer
        if (owner !== account) return
        if (foreign(updated)) throw new Error('settings of another account')
        const settledKeys = patch.onboarding_done ? [...keys, 'onboarded_at'] : keys
        Object.assign(confirmed, fields, pick(updated, settledKeys))
        server = server ? { ...server, ...fields, ...pick(updated, settledKeys) } : { ...updated }
        for (const k of settledKeys) savedSince.add(k)
        set((state) => {
          const { workout_layout, rest_enabled, rest_seconds_default } = state.settings
          return {
            settings: {
              // Standing on defaults after a failed read: anything the server says is better.
              ...(state.loadFailed ? { ...pick(state.settings, SYNCED), ...updated, workout_layout, rest_enabled, rest_seconds_default, ...pending?.answers, ...pick(state.settings, [...newest.keys()]) } : state.settings),
              ...pick(updated, mine()),
              ...(patch.onboarding_done ? pick(updated, ['onboarded_at']) : {}),
            },
            ...(fields.weight_unit && state.assumedUnit ? { assumedUnit: fields.weight_unit } : {}),
            ...(patch.onboarding_done ? { debugReplayOnboarding: false } : {}),
          }
        })
        persist()
      } catch (err) {
        if (owner === account) {
          const back = pick(replaced, mine())
          if (pending && Object.keys(back).length > 0) {
            pending = { ...pending, answers: { ...pending.answers, ...back } }
            void savePending()
          }
          // A field still waiting to be saved goes back to the waiting value, not the server's.
          set((state) => ({ settings: { ...state.settings, ...pick(confirmed, mine()), ...pick(pending?.answers ?? {}, mine()) } }))
        }
        throw err
      } finally {
        if (owner === account) {
          for (const k of mine()) newest.delete(k)
          for (const k of keys) if (sending.get(k) === settled) sending.delete(k)
        }
      }
    }

    const sendPending = async () => {
      const mine = account
      while (pending && mine === account) {
        // The signed-in user another tab may have changed, read where the token is kept.
        const user = parsed(await storage.get(STORAGE_KEYS.user).catch(() => null))
        if (mine !== account || !pending) return
        const { owner, answers } = pending
        if (isRecord(user) && user.id !== owner.user_id) return
        try {
          await save({ ...(answers as types.UserSettingsPatch), onboarding_done: true }, true)
        } catch (err) {
          // Answers the server will not take are dropped, so the done flag still gets there: first
          // all but the unit, which matters most, then that too.
          if (mine !== account || !pending || Object.keys(pending.answers).length === 0 || outboxVerdict(err) !== 'rejected') return
          const unit = pick(pending.answers, ['weight_unit'])
          pending = { ...pending, answers: Object.keys(pending.answers).length > 1 ? unit : {} }
          stale = true
          await savePending()
          continue
        }
        // The copy saying "done" is on the phone before the record that said so is gone.
        await write(() => storage.remove(onboardingPendingKey(owner)))
        if (mine !== account) return
        pending = null
        set({ onboardingPending: false })
        if (stale) void read()
        return
      }
    }

    const sendOnboarding = (): Promise<void> => {
      if (sendingPending || !pending) return sendingPending ?? Promise.resolve()
      const mine = sendPending().finally(() => {
        if (sendingPending === mine) sendingPending = null
      })
      sendingPending = mine
      return mine
    }

    // Drops everything held for whoever was signed in where. Whatever is still on its way belongs
    // to them, and changes nothing from here.
    const forget = () => {
      account++
      confirmed = {}
      newest.clear()
      sending.clear()
      savedSince.clear()
      reading = null
      server = null
      pending = null
      stale = false
      restored = false
      restoring = null
      held = null
      sendingPending = null
    }
    // The server's settings back to the defaults. The device's own three stay.
    const blank = (s: types.UserSettings): types.UserSettings => ({
      ...BASE_DEFAULTS,
      workout_layout: s.workout_layout,
      rest_enabled: s.rest_enabled,
      rest_seconds_default: s.rest_seconds_default,
    })

    return {
    settings: BASE_DEFAULTS,
    loaded: false,
    loadFailed: false,
    onboardingGate: null,
    debugReplayOnboarding: false,
    setDebugReplayOnboarding: (on) => set({ debugReplayOnboarding: on }),

    // The three client-only prefs, read from device storage with no network call.
    //
    // These have to be right on the FIRST render, not once fetch() returns, because
    // they are read by mount-only effects: the gym-layout election on the active
    // workout screen runs with an empty dependency list, so a `workout_layout` that
    // still says 'list' when it fires leaves a gym-mode user in the list layout and
    // never re-runs. `loaded` stays false — this is not the settings fetch.
    hydratePrefs: async () => {
      const prefs = await clientPrefs(storage)
      set((state) => ({ settings: { ...state.settings, ...prefs } }))
    },

    fetch: () => {
      if (ownerOf?.() && !restored) return restore().then(() => get().fetch())
      // `loaded` alone would make this a no-op forever after a failed read, because the
      // failure path sets it too — so a Retry button would do nothing at all. A load that
      // fell back to defaults is exactly the one worth attempting again.
      if (get().loaded && !get().loadFailed) {
        if (stale) void read()
        return Promise.resolve()
      }
      return read()
    },

    sync: async () => {
      await restore()
      const owed = get().loaded && (get().loadFailed || stale)
      await Promise.all([sendOnboarding(), owed ? read() : undefined])
    },

    assumedUnit: null,
    // An answer can be corrected for as long as no read has given the account's own.
    assumeUnit: (unit) => {
      if (get().loaded && !get().loadFailed) return
      if (pending?.answers.weight_unit) {
        pending = { ...pending, answers: { ...pending.answers, weight_unit: unit } }
        void savePending()
      }
      set((state) => ({ assumedUnit: unit, settings: { ...state.settings, weight_unit: unit } }))
      void restore().then(persist)
    },

    heldBack: false,
    standOnCopy: () => {
      const fields = held
      if (!fields || get().loaded) return
      held = null
      stale = true
      set((state) => ({
        settings: { ...blank(state.settings), ...fields, ...pick(state.settings, [...newest.keys()]) },
        loaded: true,
        loadFailed: false,
        heldBack: false,
        assumedUnit: null,
        onboardingGate: state.onboardingGate ?? true,
      }))
    },

    onboardingPending: false,
    finishOnboarding: async (answers) => {
      const owner = ownerOf?.()
      if (!owner) return false
      const mine = account
      const record = { owner, answers: readFields(answers, ANSWERS) }
      pending = record
      const kept = await savePending()
      if (mine !== account) return kept
      set((state) => ({
        settings: { ...state.settings, ...record.answers },
        assumedUnit: record.answers.weight_unit ?? state.assumedUnit,
        onboardingPending: true,
        onboardingGate: false,
        debugReplayOnboarding: false,
      }))
      return kept
    },

    dropOnboarding: async () => {
      const owner = ownerOf?.()
      pending = null
      set({ onboardingPending: false })
      if (owner) await write(() => storage.remove(onboardingPendingKey(owner)))
    },

    // Optimistic, then reconciled — but the optimism has to be undone when the write
    // fails, or the app shows kg while the server still holds lbs and the next launch
    // silently flips it back. Rolling back HERE rather than at each call site is what
    // makes that true for every caller, including the ones that only toggle.
    //
    // Rethrows: the caller still has to say what happened. Rollback answers "what does
    // the app believe", not "does the user know".
    update: (patch) => save(patch, false),

    setWorkoutLayout: async (layout) => {
      await storage.set(LAYOUT_KEY, layout)
      set((state) => ({ settings: { ...state.settings, workout_layout: layout } }))
    },

    setRestEnabled: async (on) => {
      await storage.set(REST_ON_KEY, String(on))
      set((state) => ({ settings: { ...state.settings, rest_enabled: on } }))
    },

    setRestSeconds: async (secs) => {
      await storage.set(REST_SEC_KEY, String(secs))
      set((state) => ({ settings: { ...state.settings, rest_seconds_default: secs } }))
    },

    // Forget the signed-in user's server-side settings (targets, unit, timezone) on
    // sign-out, but KEEP the three device-only prefs.
    //
    // They belong to the device, not the account: they live under their own storage
    // keys, sign-out does not clear those keys, and hydratePrefs() only runs once at
    // startup. Resetting them to BASE_DEFAULTS would leave the store claiming
    // workout_layout: 'list' while storage still says 'gym', with nothing to correct it
    // until the next settings fetch returns. A gym-mode user who reaches the active
    // workout screen inside that window is stuck in the list layout for the whole
    // session, because that election is a mount-only effect and never re-runs.
    reset: () => {
      forget()
      // The copy goes with the account. Waiting answers stay, like a queued workout.
      if (ownerOf) void write(() => storage.remove(COPY_KEY))
      set((state) => ({
        settings: blank(state.settings),
        loaded: false,
        loadFailed: false,
        onboardingGate: null,
        debugReplayOnboarding: false,
        assumedUnit: null,
        onboardingPending: false,
        heldBack: false,
      }))
    },

    // `loaded` stays up: taking it down would put the app behind its loader, and the server
    // field with it. Until the copy or the read answers, the defaults stand, flagged.
    reread: () => read(),

    changeServer: async () => {
      // Before the first read has settled: that one is forgotten with the rest, so ask again.
      if (!get().loaded) {
        forget()
        set({ heldBack: false, assumedUnit: null, onboardingPending: false })
        return get().fetch()
      }
      forget()
      set((state) => ({ settings: blank(state.settings), loadFailed: true, assumedUnit: null, onboardingPending: false }))
      await restore()
      void read()
    },
    }
  })
}
