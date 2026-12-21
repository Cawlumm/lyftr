import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup, ChoiceRow } from '../ui/ChoiceRow'
import { Arrive } from '../ui/Arrive'
import { FlyingObject } from './FlyingObject'
import { OnboardingStep } from './OnboardingStep'
import { PLACE_OPTIONS, WHERE_CTA_KEYS, type Place } from './places'
import type { StepFrame } from './stepProps'

// A large row's object box, and the size drawn in it: the cable machine fills its picture to the top
// edge, and at full size a pick lifts it out of the row.
const ROW_OBJECT = 104
const OBJECT = 84

interface Props extends StepFrame {
  place: Place | null
  onChange: (place: Place) => void
}

// One tap for most people. "Let me choose" is a pick like the others; the button then opens the
// full list instead of building.
export function WhereStep({ place, onChange, onContinue, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const cta = place === null ? WHERE_CTA_KEYS.none : place === 'custom' ? WHERE_CTA_KEYS.custom : WHERE_CTA_KEYS.build
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.where.title')}
      subtitle={t('onboarding.where.subtitle')}
      cta={{ label: t(cta), onPress: onContinue, disabled: place === null, arrow: place !== null }}
      error={error}
      onRetry={onRetry}
    >
      <ChoiceGroup label={t('onboarding.where.title')}>
        {PLACE_OPTIONS.map((o, i) => (
          <Arrive key={o.value} at={i + 1}>
            <ChoiceRow
              testID={`place-${o.value}`}
              size="lg"
              hue={o.hue}
              label={t(o.labelKey)}
              detail={t(o.detailKey)}
              selected={place === o.value}
              onPress={() => onChange(o.value)}
              object={<View style={{ padding: (ROW_OBJECT - OBJECT) / 2 }}><FlyingObject id={`place:${o.value}`} part={2} objectKey={o.objectKey} size={OBJECT} /></View>}
            />
          </Arrive>
        ))}
      </ChoiceGroup>
    </OnboardingStep>
  )
}
