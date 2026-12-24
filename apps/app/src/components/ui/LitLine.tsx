import { useEffect, useRef, type ReactNode } from 'react'
import { Animated, Platform, View } from 'react-native'
import { useMotion } from '../../lib/useMotion'
import { SHEET } from '../../theme/motion'
import { useTheme } from '../../theme/useTheme'
import { SHEET_LIT } from './sheetColors'

// The line of a page a sheet is changing: tinted while the sheet is up, and lit once as it closes.
export function LitLine({ active, children }: { active: boolean; children: ReactNode }) {
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const lit = useRef(new Animated.Value(0)).current
  const was = useRef(active)
  useEffect(() => {
    if (active) lit.setValue(1)
    else if (was.current) {
      if (reduced) lit.setValue(0)
      else Animated.timing(lit, { toValue: 0, duration: SHEET.flash, useNativeDriver: Platform.OS !== 'web' }).start()
    }
    was.current = active
  }, [active, reduced, lit])
  return (
    <View>
      <Animated.View
        testID="lit-line"
        style={{ position: 'absolute', top: 0, bottom: 0, left: -12, right: -12, borderRadius: 16, pointerEvents: 'none', backgroundColor: SHEET_LIT[isDark ? 'dark' : 'light'], opacity: lit }}
      />
      {children}
    </View>
  )
}
