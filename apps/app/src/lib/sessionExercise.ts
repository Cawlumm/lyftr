import type { ActiveSessionExercise, Exercise } from '@lyftr/shared'

// The row an exercise becomes when it joins a workout in progress: one blank set, nothing targeted.
export const newSessionExercise = (exercise: Exercise): ActiveSessionExercise => ({
  exercise_id: exercise.id,
  exercise,
  notes: '',
  sets: [{ set_number: 1, target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false }],
})
