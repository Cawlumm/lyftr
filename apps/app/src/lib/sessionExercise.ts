import { blankSessionSet, type ActiveSessionExercise, type Exercise } from '@lyftr/shared'

// The row an exercise becomes when it joins a workout in progress: one blank set, nothing targeted.
export const newSessionExercise = (exercise: Exercise): ActiveSessionExercise => ({
  exercise_id: exercise.id,
  exercise,
  notes: '',
  sets: [blankSessionSet(1)],
})
