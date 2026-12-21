import { View } from 'react-native'
import { countParams, dayLabel, useTranslation, type ProgramDay, type ProgramExercise } from '@lyftr/shared'
import { AppText } from '../ui/Typography'
import { CARD_TINT } from '../ui/objects/hues'
import { useTheme } from '../../theme/useTheme'
import { OptionObject } from './OptionObject'
import { objectForEquipment } from './options'
import { PlanRow } from './PlanArrival'
import { setTargets } from './setTargets'

// The tile is the blue a picked row fills with on dark: the navy art is lost on the muted surface.
function ExerciseRow({ ex }: { ex: ProgramExercise }) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const targets = setTargets(ex, t)
  return (
    <View testID="plan-exercise" accessible accessibilityRole="text" accessibilityLabel={`${ex.exercise?.name}, ${targets}`} className="flex-row items-center gap-3.5 border-t border-surface-border px-4 py-[11px]">
      <View className="h-11 w-11 items-center justify-center rounded-xl" style={{ backgroundColor: isDark ? CARD_TINT.dark : colors.muted }}>
        <OptionObject objectKey={objectForEquipment(ex.exercise?.equipment)} size={38} />
      </View>
      <View className="flex-1">
        <AppText variant="bodySemibold" className="text-[15px] leading-[21px]" numberOfLines={2}>{ex.exercise?.name}</AppText>
        <AppText variant="caption" color="secondary" className="text-[13px] leading-[18px]">{targets}</AppText>
      </View>
    </View>
  )
}

// One day of the plan with the exercises it really holds.
export function DayCard({ day }: { day: ProgramDay }) {
  const { t } = useTranslation()
  const exercises = day.exercises ?? []
  return (
    <View testID="plan-day" className="overflow-hidden rounded-[20px] border border-surface-border bg-surface-raised">
      <View className="flex-row items-center justify-between gap-3 px-4 pb-2.5 pt-4">
        <AppText variant="heading" headingLevel={2} className="flex-1 text-[20px]" numberOfLines={2}>{dayLabel(day, day.order_index)}</AppText>
        <AppText variant="caption" color="secondary" className="font-sans-semibold text-[13px]">{t('onboarding.plan.exercises', countParams(exercises.length))}</AppText>
      </View>
      {exercises.map((ex, i) => (
        <PlanRow key={ex.id ?? i} index={i}><ExerciseRow ex={ex} /></PlanRow>
      ))}
    </View>
  )
}
