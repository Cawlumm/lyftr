import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup, ChoiceRow } from '../ui/ChoiceRow'
import { FoldToggle, OPTION_FOLD, useFold } from '../ui/fold'
import { OptionObject } from './OptionObject'
import { OnboardingStep } from './OnboardingStep'
import { EQUIPMENT_CHOICES } from './options'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  equipment: readonly string[]
  onToggle: (value: string) => void
}

export function EquipmentStep({ equipment, onToggle, onContinue, busy, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  // Twelve rows run past the pinned button, so the list folds by the app's one rule: six, then "+N more", and a pick past the cut stays in view.
  const fold = useFold(EQUIPMENT_CHOICES, OPTION_FOLD, (o) => equipment.includes(o.value))
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.equipment.title')}
      subtitle={t('onboarding.equipment.subtitle')}
      cta={{ label: t('onboarding.continue'), onPress: onContinue, busy }}
      error={error}
      onRetry={onRetry}
    >
      <ChoiceGroup label={t('onboarding.equipment.title')} multiple>
        {fold.shown.map((o) => (
          <ChoiceRow
            key={o.value}
            testID={`equipment-${o.value}`}
            control="checkbox"
            size="sm"
            hue={o.hue}
            label={t(o.labelKey)}
            selected={equipment.includes(o.value)}
            onPress={() => onToggle(o.value)}
            disabled={busy}
            object={<OptionObject objectKey={o.objectKey} size={66} />}
          />
        ))}
      </ChoiceGroup>
      {fold.folds ? (
        <View className="items-start">
          <FoldToggle open={fold.open} hidden={fold.hidden} onPress={fold.toggle} />
        </View>
      ) : null}
    </OnboardingStep>
  )
}
