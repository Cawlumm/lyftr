import { Pressable } from 'react-native'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'
import { interactive } from './interaction'
import { SHEET_SOFT } from './sheetColors'

/** A soft button in the body of a sheet, for what waits behind a press: a day, a note. */
export function SheetPill({ label, onPress, selected }: {
  label: string
  onPress: () => void
  /** Given for a pill that is on or off. */
  selected?: boolean
}) {
  const { isDark } = useTheme()
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'switch'}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      aria-checked={selected}
      onPress={onPress}
      style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
      className={`min-h-11 justify-center rounded-full border-2 px-4 ${selected ? 'border-tx-primary' : 'border-transparent'} active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <AppText variant="bodySemibold">{label}</AppText>
    </Pressable>
  )
}
