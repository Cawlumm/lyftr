import { Pressable, Text } from 'react-native'
import { useTranslation, weightShort } from '@lyftr/shared'
import { useSettingsStore } from '../../../lib/lyftr'
import { haptic } from '../../../lib/haptics'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { useTheme } from '../../../theme/useTheme'

const UNITS = ['lbs', 'kg'] as const

/** Pounds or kilos, beside a weight being typed. `onSwitched` runs once the new unit counts. */
export function UnitSwitch({ onSwitched }: { onSwitched: () => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const update = useSettingsStore((s) => s.update)
  const other = unit === 'kg' ? 'lbs' : 'kg'
  const change = () => {
    haptic.select()
    // A save that fails puts the unit back by itself.
    update({ weight_unit: other }).catch(() => undefined)
    onSwitched()
  }
  return (
    <Pressable
      testID="gym-unit-switch"
      onPress={change}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={t('gym.unit.change', { unit: weightShort(unit), other: weightShort(other) })}
      className={`h-[44px] flex-row items-center rounded-full border border-surface-border px-1 active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      {UNITS.map((u) => (
        <Text key={u} maxFontSizeMultiplier={1.3} className={`overflow-hidden rounded-full px-3 py-1.5 font-sans-bold text-sm ${u === unit ? 'bg-tx-primary' : ''}`} style={{ color: u === unit ? colors.txInverse : colors.txSecondary }}>{weightShort(u)}</Text>
      ))}
    </Pressable>
  )
}
