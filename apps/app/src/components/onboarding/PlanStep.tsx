import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { countParams, useTranslation, type Program } from '@lyftr/shared'
import { AppText } from '../ui/Typography'
import { HUES } from '../ui/objects/hues'
import { useTheme } from '../../theme/useTheme'
import { useMotion } from '../../lib/useMotion'
import { EASING } from '../../theme/motion'
import { OptionObject } from './OptionObject'
import { OnboardingStep } from './OnboardingStep'
import { EQUIPMENT_CHOICES, GOAL_OPTIONS, type Days, type Goal } from './options'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  goal: Goal | null
  days: Days | null
  equipment: readonly string[]
  /** The plan the building step made; null when it was skipped or failed. */
  program: Program | null
}

function SummaryRow({ label, value }: { label: string; value: string | null }) {
  const { t } = useTranslation()
  return (
    <View accessible accessibilityLabel={`${label}: ${value ?? t('onboarding.plan.none')}`} className="min-h-[64px] justify-center gap-0.5 rounded-2xl border border-surface-border bg-surface-raised px-5 py-3">
      <AppText variant="caption" color="secondary">{label}</AppText>
      <AppText variant="heading" color={value ? 'primary' : 'secondary'} className="text-[18px]">{value ?? t('onboarding.plan.none')}</AppText>
    </View>
  )
}

// The one payoff of the last step: the goal's own object, larger, on a single soft wash. It
// settles in with a short fade and rise; under reduced motion it is simply there.
function GoalObject({ goal }: { goal: Goal }) {
  const { isDark } = useTheme()
  const motion = useMotion()
  const shown = useSharedValue(motion.reduced ? 1 : 0)
  useEffect(() => {
    shown.value = motion.reduced ? 1 : withTiming(1, { duration: motion.slow, easing: EASING.enter })
  }, [motion.reduced, motion.slow, shown])
  const style = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * 12 }] }))
  const option = GOAL_OPTIONS.find((o) => o.value === goal)!
  const wash = HUES[option.hue][isDark ? 'dark' : 'light'].wash
  return (
    <View testID="plan-object" className="items-center justify-center py-2" style={{ height: 168 }}>
      <View style={{ position: 'absolute', width: 168, height: 168, borderRadius: 84, backgroundColor: wash, opacity: isDark ? 0.55 : 0.4 }} />
      <Animated.View style={style}>
        <OptionObject objectKey={option.objectKey} size={132} />
      </Animated.View>
    </View>
  )
}

// The workout days of the plan built, each with its name and how many exercises it holds. Rest
// days are not listed: the plan is the days to train.
function ProgramDays({ program }: { program: Program }) {
  const { t } = useTranslation()
  const workoutDays = (program.days ?? []).filter((d) => !d.is_rest_day)
  return (
    <View className="gap-3">
      <AppText variant="heading" headingLevel={2} className="text-[17px]">{t('onboarding.plan.program.label')}</AppText>
      <View accessibilityRole="list" className="gap-2">
        {workoutDays.map((d, i) => {
          const name = d.name?.trim() || t('programs.day.numbered', { number: d.order_index + 1 })
          const count = (d.exercises ?? []).length
          const exercises = t('onboarding.plan.program.exercises', countParams(count))
          return (
            <View key={d.id ?? i} accessible accessibilityRole="text" accessibilityLabel={`${name}: ${exercises}`} testID="plan-day" className="min-h-[56px] flex-row items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface-raised px-5 py-3">
              <AppText variant="bodySemibold" className="flex-1" numberOfLines={2}>{name}</AppText>
              <AppText variant="caption" color="secondary">{exercises}</AppText>
            </View>
          )
        })}
      </View>
    </View>
  )
}

// The last step shows the plan that was built; with none (skipped, or it failed) it only reads
// back what was answered, and a skipped question says "Not chosen".
export function PlanStep({ goal, days, equipment, program, onContinue, busy, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const goalLabel = goal ? t(GOAL_OPTIONS.find((o) => o.value === goal)!.labelKey) : null
  const daysLabel = days ? t('onboarding.training.days.option', { count: days }) : null
  const names = EQUIPMENT_CHOICES.filter((o) => equipment.includes(o.value)).map((o) => t(o.labelKey))
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.plan.title')}
      subtitle={t('onboarding.plan.subtitle')}
      cta={{ label: t('onboarding.plan.cta'), onPress: onContinue, busy }}
      error={error}
      onRetry={onRetry}
    >
      <View className="gap-3">
        {goal ? <GoalObject goal={goal} /> : null}
        {program ? <ProgramDays program={program} /> : null}
        {program ? null : <SummaryRow label={t('onboarding.plan.goal')} value={goalLabel} />}
        {program ? null : <SummaryRow label={t('onboarding.plan.days')} value={daysLabel} />}
        {program ? null : <SummaryRow label={t('onboarding.plan.equipment')} value={names.length > 0 ? names.join(', ') : null} />}
      </View>
    </OnboardingStep>
  )
}
