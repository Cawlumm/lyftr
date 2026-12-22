import { useTranslation } from '@lyftr/shared'
import { OnboardingStep } from './OnboardingStep'
import { GOAL_OPTIONS, type Goal } from './options'
import { PictureChoices } from './PictureChoices'
import { useRoom } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  goal: Goal | null
  onChange: (goal: Goal) => void
}

// Nothing is picked until the person picks, and the button says so.
export function GoalStep({ goal, onChange, onContinue, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const { room, onWords } = useRoom()
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.goal.title')}
      subtitle={t('onboarding.goal.subtitle')}
      cta={{ label: t(goal ? 'onboarding.continue' : 'onboarding.goal.cta.choose'), onPress: onContinue, disabled: goal === null, arrow: goal !== null }}
      onWords={onWords}
      error={error}
      onRetry={onRetry}
    >
      <PictureChoices label={t('onboarding.goal.title')} name="goal" part={0} options={GOAL_OPTIONS} value={goal} onChange={onChange} room={room} />
    </OnboardingStep>
  )
}
