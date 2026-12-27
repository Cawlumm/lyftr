import { router, type Href } from 'expo-router'
import { defaultWorkoutName, type Exercise } from '@lyftr/shared'
import { useWorkoutSession } from '../../lib/lyftr'
import { newSessionExercise } from '../../lib/sessionExercise'
import { ArrowRight, Play, Plus } from '../ui/icons'

// What starting with an exercise does depends on the workout in progress: none, so start one with
// it; one without it, so add it; one that already has it, so go there.
export function useStartWithExercise(exercise: Exercise | null) {
  const session = useWorkoutSession((s) => s.session)
  const startSession = useWorkoutSession((s) => s.startSession)
  const addExercise = useWorkoutSession((s) => s.addExercise)
  const has = !!exercise && !!session?.exercises.some((e) => e.exercise_id === exercise.id)
  const labelKey = !session ? 'exercises.history.empty.start' : has ? 'exercises.history.empty.go' : 'exercises.history.empty.add'
  const run = () => {
    if (!exercise) return
    if (!session) startSession(defaultWorkoutName(), [newSessionExercise(exercise)])
    else if (!has) addExercise(newSessionExercise(exercise))
    router.push('/workouts/active' as unknown as Href)
  }
  // A plus only where something is added: going back to the workout adds nothing.
  const icon = !session ? Play : has ? ArrowRight : Plus
  return { labelKey, icon, running: !!session, run } as const
}
