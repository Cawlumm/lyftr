import { useState } from 'react'
import { shortExerciseName, useTranslation } from '@lyftr/shared'
import { useWorkoutSession } from '../../lib/lyftr'
import { haptic } from '../../lib/haptics'
import { ExercisePicker } from './ExercisePicker'

// Another exercise for what is left of one, for today: the plate and the list both open this.
export function SwapExercisePicker({ exIdx, onClose, onSwapped }: {
  exIdx: number
  onClose: () => void
  /** The row the new exercise stands in. */
  onSwapped?: (at: number) => void
}) {
  const { t } = useTranslation()
  // As it was when this opened: the swap moves rows about.
  const [{ place, row, taken }] = useState(() => {
    const rows = useWorkoutSession.getState().session?.exercises ?? []
    return { place: `${useWorkoutSession.getState().session?.client_id}:${exIdx}`, row: rows[exIdx], taken: rows.map((r) => r.exercise_id) }
  })
  if (!row) return null
  return (
    <ExercisePicker
      place={place}
      duringWorkout
      title={t('workouts.swap.title', { name: shortExerciseName(row.exercise.name) })}
      subtitle={t('workouts.swap.todayOnly')}
      muscle={row.exercise.muscle_group}
      howToAction={t('workouts.howTo.swapTo')}
      selectedIds={taken}
      onClose={onClose}
      onSelect={(exercise) => {
        const at = useWorkoutSession.getState().swapExercise(exIdx, exercise)
        if (at != null) { haptic.tap(); onSwapped?.(at) }
        onClose()
      }}
    />
  )
}
