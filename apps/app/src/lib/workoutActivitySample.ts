import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Linking from 'expo-linking'
import * as SecureStore from 'expo-secure-store'
import { blankSessionSet, i18n, type ActiveSessionExercise } from '@lyftr/shared'
import { nextTarget } from '@lyftr/shared/src/activity'
import { useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from './lyftr'
import { useRestAlert } from './restAlert'
import { applyRestOnToggle } from './restOnSetToggle'

// Proof builds only. .github/workflows/ios-sim.yml sets the flag, and the simulator job needs a
// running workout to photograph: so this signs in to the demo account of the backend the job
// starts (when it names one), starts a made-up workout, and shows any card of the design's sheet
// when the job opens its link. No other build sets the flag, and without it none of this runs.
const lift = (id: number, name: string, sets: number, lbs: number, reps: number, restSeconds?: number, more: Partial<ActiveSessionExercise> = {}, equipment = 'barbell'): ActiveSessionExercise => ({
  exercise_id: id,
  exercise: { id, name, equipment } as ActiveSessionExercise['exercise'],
  notes: '',
  ...(restSeconds != null && { rest_seconds: restSeconds }),
  sets: Array.from({ length: sets }, (_, i) => ({ ...blankSessionSet(i + 1), target_reps: reps, target_weight: lbs })),
  ...more,
})

const KG = 2.2046226218
const squat = (rest = 120) => lift(11, 'Barbell Squat', 4, 100 * KG, 5, rest)
const legPress = () => lift(12, 'Leg Press', 3, 180 * KG, 10, 120, {}, 'machine')

/** One card of the sheet the simulator job photographs: a made-up workout brought to a state. */
interface Fixture {
  unit?: 'kg' | 'lbs'
  /** The app offers the buzz at the end of a rest when this fixture's rest starts. The others
   *  count the offer as made, so its sheet is not in their pictures. */
  offer?: boolean
  /** The person's choice for the end of a rest; vibrate when not named. */
  alert?: 'sound' | 'off'
  language?: string
  exercises: () => ActiveSessionExercise[]
  /** Sets ticked before the picture, in order; the last tick starts its rest unless `rest` is false. */
  done?: number
  rest?: boolean
  /** The workout started, and its last set was done, this many minutes ago. */
  agoMin?: number
}

// The states and hard cases of the design sheet (docs/guides/live-activity.md), by name.
export const ACTIVITY_FIXTURES: Record<string, Fixture> = {
  'lifting': { exercises: () => [squat(), legPress()], done: 2, rest: false },
  'resting': { exercises: () => [squat(), legPress()], done: 3 },
  // Rests the job lets run out on the locked screen with the app stopped: what does the card
  // show 5 s and 60 s after the end? Three lengths, because the system is said to be late with
  // short ones.
  'rest-60': { exercises: () => [squat(60), legPress()], done: 3 },
  'rest-90': { exercises: () => [squat(90), legPress()], done: 3 },
  'rest-180': { exercises: () => [squat(180), legPress()], done: 3 },
  // Long enough to be pictured twice while it runs: the draining rest line.
  'rest-300': { exercises: () => [squat(300), legPress()], done: 3 },
  'last-set': { exercises: () => [squat(), legPress()], done: 3, rest: false },
  'rest-off': { exercises: () => [squat(0), legPress()], done: 3 },
  'all-done': { exercises: () => [squat(0)], done: 4 },
  'left-open': { exercises: () => [squat(), legPress()], done: 2, rest: false, agoMin: 135 },
  'lb': { unit: 'lbs', exercises: () => [lift(11, 'Barbell Squat', 4, 235, 5, 120)], done: 2, rest: false },
  'long-name': { exercises: () => [lift(21, 'Lying Close-Grip Barbell Triceps Extension Behind The Head', 3, 27.5 * KG, 12, 90, {}, 'e-z curl bar')], done: 1, rest: false },
  'spanish': { language: 'es', exercises: () => [lift(22, 'Elevación frontal de hombros con mancuernas y brazos rectos sobre la cabeza, de pie', 4, 82.5 * KG, 12, 120, {}, 'dumbbell')], done: 2, rest: false },
  'spanish-resting': { language: 'es', exercises: () => [lift(23, 'Sentadilla con barra', 4, 82.5 * KG, 12, 120)], done: 3 },
  'bodyweight': { exercises: () => [lift(24, 'Pullups', 3, 0, 8, 90, {}, 'body only')], done: 1, rest: false },
  'timed': {
    exercises: () => [{
      ...lift(25, 'Plank', 3, 0, 0, 60, {}, 'body only'),
      exercise: { id: 25, name: 'Plank', equipment: 'body only', tracking_type: 'time' } as ActiveSessionExercise['exercise'],
      sets: [1, 2, 3].map((n) => ({ ...blankSessionSet(n), target_duration: 45 })),
    }],
  },
  'superset': {
    exercises: () => [
      lift(26, 'Dumbbell Bench Press', 3, 60 * KG, 10, 90, { superset_group: 1 }, 'dumbbell'),
      lift(27, 'Bent Over Row', 3, 60 * KG, 10, 90, { superset_group: 1 }),
    ],
    done: 3,
  },
  'hour': { exercises: () => [squat(3765), legPress()], done: 3 },
  // The same rest for the alert at its end: offered first, then with the sound, then switched off.
  'hour-offer': { exercises: () => [squat(3765), legPress()], done: 3, offer: true },
  'hour-sound': { exercises: () => [squat(3765), legPress()], done: 3, alert: 'sound' },
  'hour-off': { exercises: () => [squat(3765), legPress()], done: 3, alert: 'off' },
  // The extension holds a plain placeholder under this name (targets/workout-activity): the card
  // draws it where the gear drawing would be.
  'figure': { exercises: () => [lift(29, 'Placeholder', 4, 100 * KG, 5, 120), legPress()], done: 1, rest: false },
  'figure-resting': { exercises: () => [lift(29, 'Placeholder', 4, 100 * KG, 5, 120), legPress()], done: 2 },
  'no-picture': { exercises: () => [lift(28, 'Sled Push', 4, 80 * KG, 6, 120, {}, 'sled')], done: 1, rest: false },
}

// Brings the app to one fixture: the unit and language it names, a fresh workout, its sets ticked
// the way a person ticks them (the last one with the app's own rest rule).
export async function showActivityFixture(name: string): Promise<boolean> {
  const fixture = ACTIVITY_FIXTURES[name]
  if (!fixture) return false
  const unit = fixture.unit ?? 'kg'
  await useRestAlert.getState().setOffer(fixture.offer ? 'none' : 'closed')
  await useRestAlert.getState().setMode(fixture.alert ?? 'vibrate')
  useSettingsStore.setState((state) => ({ settings: { ...state.settings, weight_unit: unit, rest_enabled: true } }))
  // Saved as a person would save it, so that a later start of the app (a press on the card with
  // the app stopped) reads the same unit and does not fall back to the account's older one.
  if (useSettingsStore.getState().loaded) void useSettingsStore.getState().update({ weight_unit: unit }).catch(() => {})
  await i18n.changeLanguage(fixture.language ?? 'en')
  const store = useWorkoutSession
  store.getState().clearRest()
  store.getState().startSession('Push day', fixture.exercises())
  const count = fixture.done ?? 0
  let at: ReturnType<typeof nextTarget> = null
  for (let n = 0; n < count; n++) {
    at = nextTarget(store.getState().session?.exercises ?? [], at)
    if (!at) break
    if (n === count - 1 && fixture.rest !== false) applyRestOnToggle(at.exIdx, at.setIdx)
    else store.getState().completeSet(at.exIdx, at.setIdx)
  }
  if (fixture.rest === false) store.getState().clearRest()
  if (fixture.agoMin) {
    const session = store.getState().session
    const then = Date.now() - fixture.agoMin * 60_000
    if (session) {
      store.setState({
        session: {
          ...session,
          started_at: new Date(then - 45 * 60_000).toISOString(),
          exercises: session.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((set) => (set.completed ? { ...set, done_at: then } : set)) })),
        },
      })
    }
  }
  return true
}

// What the simulator job reads back when the app does not come up: which of the things the root
// layout waits for has arrived, and what the Keychain says. Kept under a key of its own.
async function writeProbe(): Promise<void> {
  let keychain = 'ok'
  try {
    await SecureStore.getItemAsync('lyftr_proof_probe')
  } catch (e) {
    keychain = String((e as Error)?.message ?? e).slice(0, 200)
  }
  await AsyncStorage.setItem('lyftr_proof_boot', JSON.stringify({
    keychain,
    auth: useAuthStore.getState().isHydrated,
    signedIn: useAuthStore.getState().isAuthenticated,
    server: useServerStore.getState().isHydrated,
    settings: useSettingsStore.getState().loaded,
    workout: useWorkoutSession.getState().isHydrated,
  })).catch(() => {})
}

// The demo account of the backend the job starts beside the simulator (docs/guides/demo-and-registration.md).
async function signInToDemo(): Promise<void> {
  const url = process.env.EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE_SERVER
  if (!url || useAuthStore.getState().isAuthenticated) return
  await useServerStore.getState().setServerUrl(url)
  await useAuthStore.getState().login('demo@lyftr.local', 'password123')
}

export function startActivitySample(): (() => void) | null {
  if (process.env.EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE !== '1') return null
  let seeded = false
  let signing = false
  const seed = () => {
    const { isHydrated, session, startSession } = useWorkoutSession.getState()
    const auth = useAuthStore.getState()
    if (seeded || !isHydrated || !auth.isHydrated || !useServerStore.getState().isHydrated) return
    if (!auth.isAuthenticated && process.env.EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE_SERVER && !signing) {
      signing = true
      void signInToDemo().catch(() => {}).then(seed)
      return
    }
    if (signing && !auth.isAuthenticated && !auth.error) return
    seeded = true
    // With nobody signed in no unit is known: the pictures are then taken in kilograms.
    useSettingsStore.getState().assumeUnit('kg')
    if (session) return
    startSession('Push day', [
      // A rest long enough for the job to find the buttons and press them while it still runs.
      lift(1, 'Bench press', 4, 176.4, 8, 900),
      lift(2, 'Incline dumbbell press with a pause at the bottom', 3, 55, 10),
      lift(3, 'Triceps pushdown', 3, 66.1, 12),
    ])
  }
  const unsubscribe = useWorkoutSession.subscribe(seed)
  const unsubscribeAuth = useAuthStore.subscribe(seed)
  const unsubscribeServer = useServerStore.subscribe(seed)
  seed()
  const probe = setTimeout(() => void writeProbe(), 8000)
  // lyftr://workouts/active?activity-sample=<fixture>: the job walks the sheet with these.
  const links = Linking.addEventListener('url', ({ url }) => {
    const name = /activity-sample=([a-z0-9-]+)/.exec(url)?.[1]
    if (name) void showActivityFixture(name)
  })
  return () => {
    clearTimeout(probe)
    unsubscribe()
    unsubscribeAuth()
    unsubscribeServer()
    links.remove()
  }
}
