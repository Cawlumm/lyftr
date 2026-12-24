import * as Linking from 'expo-linking'
import { blankSessionSet, type ActiveSessionExercise } from '@lyftr/shared'
import { nextTarget } from '@lyftr/shared/src/activity'
import { useSettingsStore, useWorkoutSession } from './lyftr'
import { applyRestOnToggle } from './restOnSetToggle'

// Proof builds only. .github/workflows/ios-sim.yml sets the flag, and the simulator job needs a
// running workout to photograph without a server or an account: so this starts a made-up one, and
// ticks its next set when the job opens lyftr://activity-sample/tick (the app's own tick, with its
// rest). No other build sets the flag, and without it none of this runs.
const lift = (id: number, name: string, sets: number, lbs: number, reps: number, restSeconds?: number): ActiveSessionExercise => ({
  exercise_id: id,
  exercise: { id, name } as ActiveSessionExercise['exercise'],
  notes: '',
  ...(restSeconds != null && { rest_seconds: restSeconds }),
  sets: Array.from({ length: sets }, (_, i) => ({ ...blankSessionSet(i + 1), target_reps: reps, target_weight: lbs })),
})

export function startActivitySample(): (() => void) | null {
  if (process.env.EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE !== '1') return null
  let seeded = false
  const seed = () => {
    const { isHydrated, session, startSession } = useWorkoutSession.getState()
    if (seeded || !isHydrated) return
    seeded = true
    if (session) return
    // Nobody is signed in, so no unit is known: the pictures are taken in kilograms.
    useSettingsStore.getState().assumeUnit('kg')
    startSession('Push day', [
      lift(1, 'Bench press', 4, 176.4, 8, 120),
      lift(2, 'Incline dumbbell press with a pause at the bottom', 3, 55, 10),
      lift(3, 'Triceps pushdown', 3, 66.1, 12),
    ])
  }
  const unsubscribe = useWorkoutSession.subscribe(seed)
  seed()
  const links = Linking.addEventListener('url', ({ url }) => {
    if (!url.includes('activity-sample/tick')) return
    const at = nextTarget(useWorkoutSession.getState().session?.exercises ?? [])
    if (at) applyRestOnToggle(at.exIdx, at.setIdx)
  })
  return () => {
    unsubscribe()
    links.remove()
  }
}
