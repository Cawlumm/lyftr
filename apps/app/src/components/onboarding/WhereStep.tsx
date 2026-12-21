import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup, ChoiceRow } from '../ui/ChoiceRow'
import { OptionObject } from './OptionObject'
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
export function WhereStep({ place, onChange, onContinue, busy, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const cta = place === null ? WHERE_CTA_KEYS.none : place === 'custom' ? WHERE_CTA_KEYS.custom : WHERE_CTA_KEYS.build
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.where.title')}
      subtitle={t('onboarding.where.subtitle')}
      cta={{ label: t(cta), onPress: onContinue, disabled: place === null, busy, arrow: place !== null }}
      error={error}
      onRetry={onRetry}
    >
      <ChoiceGroup label={t('onboarding.where.title')}>
        {PLACE_OPTIONS.map((o) => (
          <ChoiceRow
            key={o.value}
            testID={`place-${o.value}`}
            size="lg"
            hue={o.hue}
            label={t(o.labelKey)}
            detail={t(o.detailKey)}
            selected={place === o.value}
            onPress={() => onChange(o.value)}
            disabled={busy}
            object={<View style={{ padding: (ROW_OBJECT - OBJECT) / 2 }}><OptionObject objectKey={o.objectKey} size={OBJECT} /></View>}
          />
        ))}
      </ChoiceGroup>
    </OnboardingStep>
  )
}
