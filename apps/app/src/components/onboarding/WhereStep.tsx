import { useTranslation } from '@lyftr/shared'
import { OnboardingStep } from './OnboardingStep'
import { PictureChoices } from './PictureChoices'
import { PLACE_OPTIONS, WHERE_CTA_KEYS, type Place } from './places'
import { useRoom } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  place: Place | null
  onChange: (place: Place) => void
}

// One tap for most people. "Let me choose" is a pick like the others; the button then opens the
// full list instead of building.
export function WhereStep({ place, onChange, onContinue, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const { room, onWords } = useRoom()
  const cta = place === null ? WHERE_CTA_KEYS.none : place === 'custom' ? WHERE_CTA_KEYS.custom : WHERE_CTA_KEYS.build
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.where.title')}
      subtitle={t('onboarding.where.subtitle')}
      cta={{ label: t(cta), onPress: onContinue, disabled: place === null, arrow: place !== null }}
      onWords={onWords}
      error={error}
      onRetry={onRetry}
    >
      <PictureChoices label={t('onboarding.where.title')} name="place" part={2} options={PLACE_OPTIONS} value={place} onChange={onChange} room={room} />
    </OnboardingStep>
  )
}
