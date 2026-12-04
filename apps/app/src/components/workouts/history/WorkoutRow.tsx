import { Pressable, View } from 'react-native'
import type { ComponentRef, Ref } from 'react'
import { router, type Href } from 'expo-router'
import { formatDay, formatDayInYear, formatNumber, formatSets, otherYear, useTranslation, workoutDay, type ExerciseWorkoutEntry } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, interactive, linkProps } from '../../ui'
import { ChevronRight } from '../../ui/icons'
import { useTheme } from '../../../theme/useTheme'

export const workoutHref = (id: number) => `/workouts/${id}`
export const openWorkout = (id: number) => router.push(workoutHref(id) as unknown as Href)

// One past workout with this exercise: date badge, the workout's name, a Record pill when it holds
// a personal record, and the sets. Used by the section and by the full list.
export function WorkoutRow({ entry, unit, bodyweight, divider = true, ref }: {
  entry: ExerciseWorkoutEntry
  /** The row's pressable, for moving focus to it. */
  ref?: Ref<ComponentRef<typeof View>>
  unit: string
  bodyweight: boolean
  divider?: boolean
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const day = workoutDay(entry)
  const gold = entry.is_record
  const sets = formatSets(entry.sets, unit, bodyweight)
  const year = otherYear(day)
  return (
    <Pressable
      ref={ref}
      {...linkProps(workoutHref(entry.workout_id), () => openWorkout(entry.workout_id))}
      accessibilityLabel={`${entry.name}, ${formatDayInYear(day)}. ${sets}`}
      className={`min-h-[72px] flex-row items-center gap-3 py-2 active:opacity-70 ${divider ? 'border-b border-surface-border' : ''} ${interactive('hover:bg-surface-muted', { inset: true })}`}
    >
      <View className={`min-h-[52px] w-12 py-1 items-center justify-center rounded-xl border ${gold ? 'border-warning-500/30 bg-warning-500/[0.08]' : 'border-surface-border bg-surface-muted'}`}>
        <AppText variant="label" color={gold ? 'warning' : 'muted'} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[10px]">{formatDay(day, 'monthShort')}</AppText>
        <AppText variant="heading" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} style={{ fontVariant: ['tabular-nums'] }}>{formatNumber(Number(day.slice(8, 10)), { decimals: 0 })}</AppText>
        {year ? <AppText variant="caption" color="muted" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[10px] leading-[12px]">{year}</AppText> : null}
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <View className="flex-row items-center gap-1.5">
          <AppText variant="subheading" numberOfLines={1} className="shrink">{entry.name}</AppText>
          {gold ? (
            <View className="rounded-full bg-warning-500/15 px-2 py-0.5">
              <AppText variant="caption" color="warning" className="font-sans-bold text-[11px]">{t('exercises.history.recent.record')}</AppText>
            </View>
          ) : null}
        </View>
        {sets ? <AppText variant="caption" color="secondary" className="text-[13px]">{sets}</AppText> : null}
      </View>
      <ChevronRight size={18} color={colors.txMuted} />
    </Pressable>
  )
}
