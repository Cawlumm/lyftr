import { router } from 'expo-router'
import { useFirstFinish } from './firstFinish'

// Where both layouts go once finishWorkout has answered: the Workouts list, or the "First workout
// done" screen when this finish was the account's first. That one opens straight over the workout, with
// no page in between; the workout's own screen turns into the list when that page is left.
export function leaveFinishedWorkout(): void {
  if (useFirstFinish.getState().finish) router.push('/workout-done')
  else router.replace('/workouts')
}
