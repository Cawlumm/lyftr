import { Pressable, View } from 'react-native'
import type { ComponentRef, Ref } from 'react'
import { formatDayInYear, formatNumber, formatSets, useTranslation, workoutDay, type ExerciseWorkoutEntry } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, interactive, linkProps } from '../../ui'
import { Trophy } from '../../ui/icons'
import { useTheme } from '../../../theme/useTheme'
import { openWorkout, workoutHref } from './links'

// One past workout with this exercise, in the list of every time: its day of the month, the sets, the
// workout's name, and a medal when it holds a record. The month stands over the group.
export function WorkoutRow({ entry, unit, bodyweight, divider = true, ref }: {
  entry: ExerciseWorkoutEntry
  /** The row's pressable, for moving focus to it. */
  ref?: Ref<ComponentRef<typeof View>>
  unit: string
  bodyweight: boolean
  divider?: boolean
}) {
  const { t } = useTranslation()
  const { brand } = useTheme()
  const day = workoutDay(entry)
  const sets = formatSets(entry.sets, unit, bodyweight)
  return (
    <Pressable
      ref={ref}
      {...linkProps(workoutHref(entry.workout_id), () => openWorkout(entry.workout_id))}
      accessibilityLabel={`${entry.name}, ${formatDayInYear(day)}. ${sets}${entry.is_record ? `. ${t('exercises.history.recent.record')}` : ''}`}
      className={`min-h-[56px] flex-row items-center gap-3 py-2 active:opacity-70 ${divider ? 'border-b border-surface-border' : ''} ${interactive('hover:bg-surface-muted', { inset: true })}`}
    >
      <AppText variant="heading" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="w-9" style={{ fontVariant: ['tabular-nums'] }}>{formatNumber(Number(day.slice(8, 10)), { decimals: 0 })}</AppText>
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold" style={{ fontVariant: ['tabular-nums'] }}>{sets}</AppText>
        <AppText variant="caption" color="muted" numberOfLines={1}>{entry.name}</AppText>
      </View>
      {entry.is_record ? <Trophy size={18} color={brand.warningSoft} /> : null}
    </Pressable>
  )
}
