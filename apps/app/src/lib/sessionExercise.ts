import { blankSessionSet, fillFromLast, type ActiveSessionExercise, type Exercise } from '@lyftr/shared'
import { lastTimesNow } from './useLastTime'

// The row an exercise becomes when it joins a workout in progress: one set, nothing targeted,
// started from last time when there is one.
export const newSessionExercise = (exercise: Exercise): ActiveSessionExercise =>
  fillFromLast([{
    exercise_id: exercise.id,
    exercise,
    notes: '',
    sets: [blankSessionSet(1)],
  }], lastTimesNow())[0]
