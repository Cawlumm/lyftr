import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup, ChoiceRow } from '../ui/ChoiceRow'
import { OptionObject } from './OptionObject'
import { OnboardingStep } from './OnboardingStep'
import { UNIT_OPTIONS, type WeightUnit } from './options'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  /** The unit shown picked: the person's choice, or the device default until they choose. */
  unit: WeightUnit
  onChange: (u: WeightUnit) => void
}

export function UnitsStep({ unit, onChange, onContinue, busy, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.units.title')}
      subtitle={t('onboarding.units.subtitle')}
      cta={{ label: t('onboarding.continue'), onPress: onContinue, busy }}
      error={error}
      onRetry={onRetry}
    >
      <ChoiceGroup label={t('onboarding.units.title')}>
        {UNIT_OPTIONS.map((o) => (
          <ChoiceRow
            key={o.value}
            testID={`unit-${o.value}`}
            size="lg"
            hue={o.hue}
            label={t(o.labelKey)}
            detail={t(o.detailKey)}
            selected={unit === o.value}
            onPress={() => onChange(o.value)}
            disabled={busy}
            object={<OptionObject objectKey={o.objectKey} size={104} />}
          />
        ))}
      </ChoiceGroup>
    </OnboardingStep>
  )
}
