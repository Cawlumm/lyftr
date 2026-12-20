import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup, ChoiceRow } from '../ui/ChoiceRow'
import { OptionObject } from './OptionObject'
import { OnboardingStep } from './OnboardingStep'
import { GOAL_CTA_KEYS, GOAL_CTA_NONE_KEY, GOAL_OPTIONS, type Goal } from './options'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  goal: Goal | null
  onChange: (goal: Goal) => void
}

// Nothing is picked until the person picks: the button says so, and turns into the goal's own
// words once they have.
export function GoalStep({ goal, onChange, onContinue, busy, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.goal.title')}
      subtitle={t('onboarding.goal.subtitle')}
      cta={{ label: t(goal ? GOAL_CTA_KEYS[goal] : GOAL_CTA_NONE_KEY), onPress: onContinue, disabled: goal === null, busy, arrow: goal !== null }}
      error={error}
      onRetry={onRetry}
    >
      <ChoiceGroup label={t('onboarding.goal.title')}>
        {GOAL_OPTIONS.map((o) => (
          <ChoiceRow
            key={o.value}
            testID={`goal-${o.value}`}
            size="lg"
            hue={o.hue}
            label={t(o.labelKey)}
            detail={t(o.detailKey)}
            selected={goal === o.value}
            onPress={() => onChange(o.value)}
            disabled={busy}
            object={<OptionObject objectKey={o.objectKey} size={104} />}
          />
        ))}
      </ChoiceGroup>
    </OnboardingStep>
  )
}
