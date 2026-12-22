import { exerciseDone, type ActiveSessionExercise } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'

/** A set was just ticked: a firmer one when it was the exercise's last. */
export function setHaptic(sets: ActiveSessionExercise['sets']) {
  if (exerciseDone(sets)) haptic.success()
  else haptic.commit()
}
