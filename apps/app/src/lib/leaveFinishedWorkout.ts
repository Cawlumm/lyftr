import { router } from 'expo-router'
import { useFinished } from './finished'

// Where the workout goes once finishWorkout has answered: its finish page, which opens straight over
// the workout with no page in between; the workout's own screen turns into the list when that page is
// left. With nothing to show there, the Workouts list.
export function leaveFinishedWorkout(): void {
  if (useFinished.getState().finish) router.push('/workout-done')
  else router.replace('/workouts')
}
