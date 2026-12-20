import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui/Typography'
import { OnboardingStep } from './OnboardingStep'
import { EQUIPMENT_CHOICES, GOAL_OPTIONS, type Days, type Goal } from './options'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  goal: Goal | null
  days: Days | null
  equipment: readonly string[]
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

// The last step only reads back what was answered; a skipped question says "Not set".
export function PlanStep({ goal, days, equipment, onContinue, busy, error, onRetry, ...frame }: Props) {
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
        <SummaryRow label={t('onboarding.plan.goal')} value={goalLabel} />
        <SummaryRow label={t('onboarding.plan.days')} value={daysLabel} />
        <SummaryRow label={t('onboarding.plan.equipment')} value={names.length > 0 ? names.join(', ') : null} />
      </View>
    </OnboardingStep>
  )
}
