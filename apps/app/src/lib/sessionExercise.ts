import { blankSessionSet, fillFromLast, type ActiveSessionExercise, type Exercise } from '@lyftr/shared'
import { lastTimesNow, useWorkoutSession } from './lyftr'

// The row an exercise becomes when it joins a workout in progress: one set, nothing targeted,
// started from last time when there is one. The rows already there count, for a second block.
export function newSessionExercise(exercise: Exercise): ActiveSessionExercise {
  const row = { exercise_id: exercise.id, exercise, notes: '', sets: [blankSessionSet(1)] }
  const before = useWorkoutSession.getState().session?.exercises ?? []
  return fillFromLast([...before, row], lastTimesNow())[before.length]
}
