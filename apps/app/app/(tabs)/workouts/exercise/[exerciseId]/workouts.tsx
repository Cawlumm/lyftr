import { ExerciseWorkoutsScreen } from '../../../../../src/components/workouts/history/ExerciseWorkoutsScreen'

// Workouts-tab leaf for an exercise's full workout list; the programs tab has its own copy so
// back stays in its tab (see ExerciseDetailScreen).
export default function WorkoutsExerciseWorkouts() {
  return <ExerciseWorkoutsScreen backFallback="/workouts" />
}
