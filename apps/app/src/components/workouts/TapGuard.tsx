import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

export const TAP_GUARD_MS = 350

// Over a page a button has just opened: the second tap of a double tap would press whatever now
// stands under the finger.
export function TapGuard() {
  const [up, setUp] = useState(true)
  useEffect(() => {
    const id = setTimeout(() => setUp(false), TAP_GUARD_MS)
    return () => clearTimeout(id)
  }, [])
  return up ? <View testID="tap-guard" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} /> : null
}
