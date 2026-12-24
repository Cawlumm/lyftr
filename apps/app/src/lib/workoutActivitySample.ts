import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Linking from 'expo-linking'
import * as SecureStore from 'expo-secure-store'
import { blankSessionSet, type ActiveSessionExercise } from '@lyftr/shared'
import { nextTarget } from '@lyftr/shared/src/activity'
import { useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from './lyftr'
import { applyRestOnToggle } from './restOnSetToggle'

// Proof builds only. .github/workflows/ios-sim.yml sets the flag, and the simulator job needs a
// running workout to photograph: so this signs in to the demo account of the backend the job
// starts (when it names one), starts a made-up workout, and
// ticks its next set when the job opens lyftr://activity-sample/tick (the app's own tick, with its
// rest). No other build sets the flag, and without it none of this runs.
const lift = (id: number, name: string, sets: number, lbs: number, reps: number, restSeconds?: number): ActiveSessionExercise => ({
  exercise_id: id,
  exercise: { id, name } as ActiveSessionExercise['exercise'],
  notes: '',
  ...(restSeconds != null && { rest_seconds: restSeconds }),
  sets: Array.from({ length: sets }, (_, i) => ({ ...blankSessionSet(i + 1), target_reps: reps, target_weight: lbs })),
})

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
  const links = Linking.addEventListener('url', ({ url }) => {
    if (!url.includes('activity-sample/tick')) return
    const at = nextTarget(useWorkoutSession.getState().session?.exercises ?? [])
    if (at) applyRestOnToggle(at.exIdx, at.setIdx)
  })
  return () => {
    clearTimeout(probe)
    unsubscribe()
    unsubscribeAuth()
    unsubscribeServer()
    links.remove()
  }
}
