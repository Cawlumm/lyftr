import { View } from 'react-native'
import { shortExerciseName, useTranslation, type ProgramDay, type ProgramExercise, type Translate } from '@lyftr/shared'
import { AppText } from '../ui/Typography'
import { CHOICE, ON_NAVY } from '../ui/objects/hues'
import { COLORS } from '../ui/lyftrBar/shape'
import { daySize } from '../../lib/daySize'
import { useTheme } from '../../theme/useTheme'
import { EquipmentTile } from '../workouts/EquipmentTile'
import { ExerciseImage } from '../workouts/ExerciseImage'
import { PlanRow } from './PlanArrival'
import { setTargets } from './setTargets'

const TILE = 48

// The photo shows what the exercise is; its equipment stands in until the photo is there, or if it never is.
function ExerciseRow({ ex }: { ex: ProgramExercise }) {
  const { t } = useTranslation()
  const line = setTargets(ex, t)
  return (
    <View testID="plan-exercise" accessible accessibilityRole="text" accessibilityLabel={`${ex.exercise?.name}, ${line}`} className="flex-row items-center gap-3.5 border-t border-surface-border px-4 py-[7px]">
      <ExerciseImage
        size="tile"
        url={ex.exercise?.image_url}
        photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }}
        fallback={<EquipmentTile exercise={ex.exercise} size={TILE} />}
      />
      <View className="flex-1">
        <AppText variant="bodySemibold" className="text-[15px] leading-[20px]" numberOfLines={2}>{shortExerciseName(ex.exercise?.name ?? '')}</AppText>
        <AppText variant="caption" color="secondary" className="text-[13px] leading-[18px]">{line}</AppText>
      </View>
    </View>
  )
}

// One day of the plan with the exercises it really holds, by its number: a new lifter is told no split.
// Its heading is the app icon's navy: the barbell lands as that icon, and the card opens out of it.
export function DayCard({ day, number }: { day: ProgramDay; number: number }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const exercises = day.exercises ?? []
  return (
    <View testID="plan-day" className="overflow-hidden rounded-3xl border bg-surface-raised" style={{ borderColor: CHOICE[isDark ? 'dark' : 'light'].edge }}>
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 px-4 pb-3.5 pt-4" style={{ backgroundColor: COLORS.navy }}>
        <AppText variant="heading" headingLevel={2} style={{ fontSize: 24, lineHeight: 28, letterSpacing: -0.4, color: ON_NAVY.text }} numberOfLines={2}>{t('onboarding.plan.dayNumber', { number })}</AppText>
        <AppText variant="caption" className="font-sans-semibold text-[13px] leading-[18px]" style={{ color: ON_NAVY.quiet }}>{daySize(t, day)}</AppText>
      </View>
      {exercises.map((ex, i) => (
        <PlanRow key={ex.id ?? i} index={i}><ExerciseRow ex={ex} /></PlanRow>
      ))}
    </View>
  )
}
