import { Pressable } from 'react-native'
import type { LucideIcon } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { PLATE, ROUND_BUTTON } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'

/** A round button beside the main button. */
export function RoundButton({ testID, label, icon: Icon, size, disabled, onPress }: {
  testID: string
  label: string
  icon: LucideIcon
  size: number
  disabled?: boolean
  onPress: () => void
}) {
  const { isDark } = useTheme()
  const theme = isDark ? 'dark' : 'light'
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      className={`items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70', { disabled })}`}
      style={{ width: size, height: size, backgroundColor: ROUND_BUTTON[theme], opacity: disabled ? 0.38 : 1 }}
    >
      <Icon size={26} color={PLATE[theme].text} strokeWidth={2.1} />
    </Pressable>
  )
}
