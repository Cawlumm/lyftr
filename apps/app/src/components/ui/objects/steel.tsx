import { View, type StyleProp, type ViewStyle } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTheme } from '../../../theme/useTheme'
import { POLE, POLE_STOPS, STEEL } from './hues'

// The bar and the pole that plates are threaded on: the one place they are drawn.

/** A round steel bar lying down. `stops` move the light: a thick collar holds it a little lower. */
export function Rod({ style, stops = [0, 0.12, 0.3, 0.55, 1], testID }: {
  style: StyleProp<ViewStyle>
  stops?: readonly [number, number, number, number, number]
  testID?: string
}) {
  const { isDark } = useTheme()
  const ink = STEEL[isDark ? 'dark' : 'light']
  return <LinearGradient testID={testID} pointerEvents="none" colors={[ink.shade, ink.body, ink.light, ink.body, ink.shade]} locations={stops} style={[{ position: 'absolute' }, style]} />
}

export const POLE_W = 6
const CAP = 3.4

/** An upright pole with a flat cap. `through` rounds its foot, to sit in a plate's hole. */
export function Pole({ style, through }: { style: StyleProp<ViewStyle>; through?: boolean }) {
  const { isDark } = useTheme()
  return (
    <LinearGradient
      testID={through ? 'pole-through' : 'pole'}
      pointerEvents="none"
      colors={POLE[isDark ? 'dark' : 'light']}
      locations={POLE_STOPS}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={[{ position: 'absolute', width: POLE_W, borderTopLeftRadius: 3, borderTopRightRadius: 3, borderBottomLeftRadius: through ? 2 : 0, borderBottomRightRadius: through ? 2 : 0 }, style]}
    >
      <View style={{ height: CAP, borderRadius: CAP / 2, backgroundColor: '#FFFFFF' }} />
    </LinearGradient>
  )
}
