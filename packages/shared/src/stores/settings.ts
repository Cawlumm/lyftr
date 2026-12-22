import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import { LyftrClient } from '../client'

// Client-only pref keys (device storage, not server-side).
const LAYOUT_KEY = 'lyftr_workout_layout'
const REST_ON_KEY = 'lyftr_rest_enabled'
const REST_SEC_KEY = 'lyftr_rest_seconds'

type ClientPrefs = Pick<types.UserSettings, 'workout_layout' | 'rest_enabled' | 'rest_seconds_default'>

// Client-only prefs — re-applied over any backend fetch so a settings GET/PUT never
// clobbers them.
async function clientPrefs(storage: StorageAdapter): Promise<ClientPrefs> {
  const [layout, restOn, restSec] = await Promise.all([
    storage.get(LAYOUT_KEY),
    storage.get(REST_ON_KEY),
    storage.get(REST_SEC_KEY),
  ])
  return {
    workout_layout: (layout as 'list' | 'gym') ?? 'list',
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
  workout_layout: 'list',
  rest_enabled: true,
  rest_seconds_default: 90,
  timezone: 'UTC',
  display_name: '',
}

// Whether these are targets a person set. A new account is given the defaults, so numbers equal to
// them are nobody's choice.
export const hasOwnTargets = (s: types.UserSettings): boolean =>
  s.calorie_target !== BASE_DEFAULTS.calorie_target || s.protein_target !== BASE_DEFAULTS.protein_target ||
  s.carb_target !== BASE_DEFAULTS.carb_target || s.fat_target !== BASE_DEFAULTS.fat_target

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
  // Device-only prefs, no network. Call before first render.
  hydratePrefs: () => Promise<void>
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

  return create<SettingsStore>((set, get) => ({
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
      // `loaded` alone would make this a no-op forever after a failed read, because the
      // failure path sets it too — so a Retry button would do nothing at all. A load that
      // fell back to defaults is exactly the one worth attempting again.
      if (get().loaded && !get().loadFailed) return Promise.resolve()
      // One read at a time, whoever asks: a second one that failed later would put a good load
      // back on defaults.
      if (reading) return reading
      const owner = account
      savedSince.clear()
      const read = async () => {
        const prefs = await clientPrefs(storage)
        try {
          const s = await client.userAPI.getSettings()
          if (owner !== account) return
          // What was saved since the read left is newer than what it brings.
          confirmed = { ...s, ...pick(confirmed, [...savedSince]) }
          // Render on what we already have, then reconcile the zone in the background.
          // Awaiting the PATCH would put a write on the critical path of loading
          // settings — on a stalled connection every screen that gates on `loaded`
          // waits for a socket timeout instead of showing data already in hand.
          set((state) => ({
            settings: { ...s, ...prefs, ...pick(state.settings, [...savedSince, ...newest.keys()]) },
            loaded: true,
            loadFailed: false,
            onboardingGate: state.onboardingGate ?? ('onboarded_at' in s && s.onboarded_at === null),
          }))
          void syncTimezone(s).then((synced) => {
            // Only the timezone is written back. Splatting the whole response would
            // undo anything the user changed while the PATCH was in flight — flipping
            // to kg mid-sync would silently revert, because the response carries the
            // pre-edit values for every other field.
            if (synced !== s && owner === account) {
              confirmed.timezone = synced.timezone
              set((state) => ({ settings: { ...state.settings, timezone: synced.timezone } }))
            }
          })
        } catch {
          if (owner !== account) return
          // Still `loaded`, because blocking every screen on a settings read would be
          // worse — but flagged, so a screen that can WRITE these values knows they are
          // substitutes rather than the user's.
          set((state) => ({ settings: { ...state.settings, ...prefs }, loaded: true, loadFailed: true, onboardingGate: state.onboardingGate ?? false }))
        }
      }
      const mine = read().finally(() => {
        if (reading === mine) reading = null
      })
      reading = mine
      return mine
    },

    // Optimistic, then reconciled — but the optimism has to be undone when the write
    // fails, or the app shows kg while the server still holds lbs and the next launch
    // silently flips it back. Rolling back HERE rather than at each call site is what
    // makes that true for every caller, including the ones that only toggle.
    //
    // Rethrows: the caller still has to say what happened. Rollback answers "what does
    // the app believe", not "does the user know".
    update: async (patch) => {
      // onboarding_done is a write-only instruction, not a field: the server answers it
      // with onboarded_at, and that response is what flips the route gate. Merging the
      // flag here would put a key in settings that no GET ever returns.
      const fields: Partial<types.UserSettings> = { ...patch }
      delete (fields as { onboarding_done?: boolean }).onboarding_done
      const keys = Object.keys(fields)
      const owner = account
      const save = ++saves
      const mine = () => keys.filter((k) => newest.get(k) === save)
      for (const k of keys) {
        // Its first save since the last answer: what is there now is what the server has.
        if (!newest.has(k) && !(k in confirmed)) Object.assign(confirmed, pick(get().settings, [k]))
        newest.set(k, save)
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
        const settledKeys = patch.onboarding_done ? [...keys, 'onboarded_at'] : keys
        Object.assign(confirmed, fields, pick(updated, settledKeys))
        for (const k of settledKeys) savedSince.add(k)
        set((state) => {
          const { workout_layout, rest_enabled, rest_seconds_default } = state.settings
          return {
            settings: {
              // Standing on defaults after a failed read: anything the server says is better.
              ...(state.loadFailed ? { ...updated, workout_layout, rest_enabled, rest_seconds_default, ...pick(state.settings, [...newest.keys()]) } : state.settings),
              ...pick(updated, mine()),
              ...(patch.onboarding_done ? pick(updated, ['onboarded_at']) : {}),
            },
            ...(patch.onboarding_done ? { debugReplayOnboarding: false } : {}),
          }
        })
      } catch (err) {
        if (owner === account) set((state) => ({ settings: { ...state.settings, ...pick(confirmed, mine()) } }))
        throw err
      } finally {
        if (owner === account) {
          for (const k of mine()) newest.delete(k)
          for (const k of keys) if (sending.get(k) === settled) sending.delete(k)
        }
      }
    },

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
      // Whatever is still on its way belongs to the account that just left.
      account++
      confirmed = {}
      newest.clear()
      sending.clear()
      savedSince.clear()
      reading = null
      set((state) => ({
        settings: {
          ...BASE_DEFAULTS,
          workout_layout: state.settings.workout_layout,
          rest_enabled: state.settings.rest_enabled,
          rest_seconds_default: state.settings.rest_seconds_default,
        },
        loaded: false,
        loadFailed: false,
        onboardingGate: null,
        debugReplayOnboarding: false,
      }))
    },
  }))
}
