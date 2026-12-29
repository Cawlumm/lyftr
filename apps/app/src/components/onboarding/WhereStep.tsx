import { useTranslation } from '@lyftr/shared'
import { OnboardingStep } from './OnboardingStep'
import { PictureChoices } from './PictureChoices'
import { PLACE_OPTIONS, type Place } from './places'
import { useRoom } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  place: Place | null
  onAnswer: (place: Place) => void
}

// One tap for most people. "Let me choose" opens the full list instead of moving on.
export function WhereStep({ place, onAnswer, ...frame }: Props) {
  const { t } = useTranslation()
  const { room, onWords } = useRoom()
  return (
    <OnboardingStep {...frame} title={t('onboarding.where.title')} subtitle={t('onboarding.where.subtitle')} onWords={onWords}>
      <PictureChoices label={t('onboarding.where.title')} name="place" part={3} options={PLACE_OPTIONS} value={place} onChange={onAnswer} room={room} />
    </OnboardingStep>
  )
}
