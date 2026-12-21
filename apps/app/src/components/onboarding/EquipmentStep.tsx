import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup } from '../ui/choice'
import { SMALL_ART, SmallChoiceTile, TileGrid } from '../ui/ChoiceTile'
import { Arrive } from '../ui/Arrive'
import { FlyingObject } from './FlyingObject'
import { OnboardingStep } from './OnboardingStep'
import { EQUIPMENT_CHOICES } from './options'
import { WHERE_CTA_KEYS } from './places'
import { useCompact } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  equipment: readonly string[]
  onToggle: (value: string) => void
}

// The full list behind "Let me choose". Something has to be ticked: an empty list would quietly
// build a plan for someone with no equipment, which is its own choice on the step before. All ten are
// shown, against the fold rule (docs/guides/form-pages.md): two to a row they fit on a usual phone.
export function EquipmentStep({ equipment, onToggle, onContinue, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const compact = useCompact()
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.equipment.title')}
      subtitle={t('onboarding.equipment.subtitle')}
      cta={{ label: t(equipment.length > 0 ? WHERE_CTA_KEYS.build : WHERE_CTA_KEYS.listEmpty), onPress: onContinue, disabled: equipment.length === 0, arrow: equipment.length > 0 }}
      error={error}
      onRetry={onRetry}
    >
      <ChoiceGroup label={t('onboarding.equipment.title')} multiple>
        <TileGrid>
          {EQUIPMENT_CHOICES.map((o, i) => (
            <Arrive key={o.value} at={Math.floor(i / 2) + 1} fill>
              <SmallChoiceTile
                testID={`equipment-${o.value}`}
                control="checkbox"
                compact={compact}
                label={t(o.labelKey)}
                selected={equipment.includes(o.value)}
                onPress={() => onToggle(o.value)}
                object={<FlyingObject id={`equipment:${o.value}`} part={2} objectKey={o.objectKey} size={SMALL_ART} />}
              />
            </Arrive>
          ))}
        </TileGrid>
      </ChoiceGroup>
    </OnboardingStep>
  )
}
