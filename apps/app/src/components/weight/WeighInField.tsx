import { BODYWEIGHT_STEP, clampStep, maxWeight, useTranslation, weightShort } from '@lyftr/shared'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { UnitLock } from '../settings/UnitQuestion'
import { Scale } from '../ui/icons'
import { KEYBOARD_DONE_ID } from '../ui/KeyboardDoneAccessory'
import { NumberField } from '../ui/NumberField'
import { StepperTile } from '../ui/StepperTile'
import { setColumnLabel } from '../workouts/SetFields'

interface Props {
  /** The text in the box, in the account's unit (useWeightEntry). */
  value: string
  onChange: (next: string) => void
  accessibilityLabel: string
}

// The body weight of a weigh-in. While the unit is unknown it shows no number, claims no unit and
// takes nothing (UnitLock).
export function WeighInField({ value, onChange, accessibilityLabel }: Props) {
  const { t } = useTranslation()
  const unit = useDisplayUnit()
  const locked = !unit
  const label = setColumnLabel('weight', weightShort(unit), t)
  return (
    <UnitLock locked={locked}>
      <StepperTile
        disabled={locked}
        icon={Scale}
        label={label}
        required
        name={t('common.weightName')}
        step={BODYWEIGHT_STEP}
        onStep={(d) => onChange(String(clampStep(parseFloat(value) || 0, d, { min: 0, max: maxWeight(unit) })))}
      >
        <NumberField
          disabled={locked}
          inputMode="decimal"
          value={locked ? '' : value}
          onChange={onChange}
          required
          placeholder={locked ? '–' : '0'}
          accessibilityLabel={accessibilityLabel}
          inputAccessoryViewID={KEYBOARD_DONE_ID}
        />
      </StepperTile>
    </UnitLock>
  )
}
