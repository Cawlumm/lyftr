import { Pressable } from 'react-native'
import type { LucideIcon } from './icons'
import { interactive } from './interaction'
import { PLATE, ROUND_BUTTON } from './objects/hues'
import { useTheme } from '../../theme/useTheme'

/** A round button beside the main button. */
export function RoundButton({ testID, label, icon: Icon, size, disabled, filled, onPress }: {
  testID: string
  label: string
  icon: LucideIcon
  size: number
  disabled?: boolean
  /** Given for one that is on or off: its glyph is filled while on. */
  filled?: boolean
  onPress: () => void
}) {
  const { isDark } = useTheme()
  const theme = isDark ? 'dark' : 'light'
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: filled }}
      className={`items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70', { disabled })}`}
      style={{ width: size, height: size, backgroundColor: ROUND_BUTTON[theme], opacity: disabled ? 0.38 : 1 }}
    >
      <Icon size={26} color={PLATE[theme].text} strokeWidth={2.1} fill={filled ? PLATE[theme].text : 'none'} />
    </Pressable>
  )
}
