import { Platform, Switch } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useTheme } from '../../theme/useTheme'

interface Props {
  value: boolean
  onValueChange: (next: boolean) => void
  disabled?: boolean
  accessibilityLabel?: string
}

// The app's boolean control — a themed platform Switch (on, it fills like the main button) with a
// selection tick on flip, so every on/off setting reads and feels the same. Booleans use
// this instead of a two-segment control (common iOS and workout-tracker convention).
export function Toggle({ value, onValueChange, disabled = false, accessibilityLabel }: Props) {
  const { colors } = useTheme()
  const thumb = value ? colors.ctaInk : '#ffffff'
  return (
    <Switch
      value={value}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      onValueChange={(v) => {
        Haptics.selectionAsync().catch(() => {})
        onValueChange(v)
      }}
      trackColor={{ false: colors.track, true: colors.cta }}
      thumbColor={thumb}
      // react-native-web draws an on thumb in activeThumbColor, not thumbColor, and defaults it
      // to Material teal.
      {...((Platform.OS === 'web' ? { activeThumbColor: colors.ctaInk } : null) as object)}
      ios_backgroundColor={colors.track}
    />
  )
}
