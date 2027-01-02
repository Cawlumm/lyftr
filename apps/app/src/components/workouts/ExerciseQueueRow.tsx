import { Pressable, View } from 'react-native'
import { shortExerciseName, exerciseDone, setProgress, useTranslation, type ActiveSessionExercise } from '@lyftr/shared'
import { AppText } from '../ui'
import { CheckCircle2, ChevronRight } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { ExerciseImage } from './ExerciseImage'

/** Fixed, so the list can work out where the open exercise will be before it is laid out. */
export const QUEUE_ROW_H = 64

// An exercise that is not the one being done, in a new lifter's workout: one line that opens it.
export function ExerciseQueueRow({ ex, index, next, onOpen }: { ex: ActiveSessionExercise; index: number; next: boolean; onOpen: (index: number) => void }) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const done = exerciseDone(ex.sets)
  const state = done ? t('workouts.active.doneRow') : next ? t('workouts.active.upNext') : t('common.count.sets', { count: setProgress(ex.sets).total })
  return (
    <Pressable
      testID="exercise-queue-row"
      onPress={() => onOpen(index)}
      accessibilityRole="button"
      accessibilityLabel={t('workouts.active.openExercise', { state, name: ex.exercise.name })}
      style={{ height: QUEUE_ROW_H }}
      className={`flex-row items-center gap-3.5 rounded-[20px] border border-surface-border bg-surface-raised px-3.5 ${PRESS.card} ${interactive('hover:bg-surface-muted')}`}
    >
      <ExerciseImage sky exercise={ex.exercise} url={ex.exercise.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise.photo_id }} />
      <View className="min-w-0 flex-1">
        <AppText variant="caption" color="secondary" numberOfLines={1}>{state}</AppText>
        <AppText variant="bodySemibold" numberOfLines={1}>{shortExerciseName(ex.exercise.name)}</AppText>
      </View>
      {done ? <CheckCircle2 size={20} color={accent} /> : <ChevronRight size={18} color={colors.txMuted} />}
    </Pressable>
  )
}
