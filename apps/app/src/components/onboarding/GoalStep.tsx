import { useTranslation } from '@lyftr/shared'
import type { FooterAction } from './OnboardingFooter'
import { OnboardingStep } from './OnboardingStep'
import { GOAL_OPTIONS, type Goal } from './options'
import { PictureChoices } from './PictureChoices'
import { useRoom } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  goal: Goal | null
  onAnswer: (goal: Goal) => void
  /** For someone who needs no plan made for them; left out where one was made already. */
  onOwnPlan?: Omit<FooterAction, 'label'>
}

export function GoalStep({ goal, onAnswer, onOwnPlan, ...frame }: Props) {
  const { t } = useTranslation()
  const { room, onWords } = useRoom()
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.goal.title')}
      subtitle={t('onboarding.goal.subtitle')}
      others={onOwnPlan && [{ label: t('onboarding.goal.ownPlan'), ...onOwnPlan }]}
      onWords={onWords}
    >
      <PictureChoices label={t('onboarding.goal.title')} name="goal" part={0} options={GOAL_OPTIONS} value={goal} onChange={onAnswer} room={room} />
    </OnboardingStep>
  )
}
