import { router } from 'expo-router'
import { useFirstFinish } from './firstFinish'

// Where both layouts go once finishWorkout has answered: the Workouts list, and over it the
// "First workout done" screen when this finish was the account's first.
export function leaveFinishedWorkout(): void {
  router.replace('/workouts')
  if (useFirstFinish.getState().finish) router.push('/workout-done')
}
