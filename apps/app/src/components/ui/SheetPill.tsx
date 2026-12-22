import { Pressable } from 'react-native'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'
import { interactive } from './interaction'
import { SHEET_SOFT } from './sheetColors'

/** A soft button in the body of a sheet, for what waits behind a press: a day, a note. */
export function SheetPill({ label, onPress }: { label: string; onPress: () => void }) {
  const { isDark } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
      className={`min-h-11 justify-center rounded-full px-4 active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <AppText variant="bodySemibold">{label}</AppText>
    </Pressable>
  )
}
