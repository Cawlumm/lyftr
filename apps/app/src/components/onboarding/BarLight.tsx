import { useMemo } from 'react'
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated'
import { useTheme } from '../../theme/useTheme'
import { SoftEllipse } from '../auth/SoftEllipse'
import type { BarValues } from '../ui/lyftrBar/useLyftrBar'
import { BAR_LIGHT } from '../ui/objects/hues'

const FULL = 460
const HEADER = { width: 260, height: 150 }

// The light the barbell stands in. It is wherever the bar is, and as big as the bar is; it does not
// follow its dips and hops.
export function BarLight({ bar, headerScale }: { bar: BarValues; headerScale: number }) {
  const { isDark } = useTheme()
  const light = BAR_LIGHT[isDark ? 'dark' : 'light']
  const style = useAnimatedStyle(() => ({
    opacity: bar.opacity.value,
    transform: [
      { translateX: bar.x.value - FULL / 2 },
      { translateY: bar.y.value - FULL / 2 },
      { scaleX: interpolate(bar.scale.value, [headerScale, 1], [HEADER.width / FULL, 1], 'clamp') },
      { scaleY: interpolate(bar.scale.value, [headerScale, 1], [HEADER.height / FULL, 1], 'clamp') },
    ],
  }))
  // Drawn once at its largest and only ever scaled.
  const ellipse = useMemo(() => <SoftEllipse width={FULL} height={FULL} color={light.color} opacity={light.opacity} />, [light])
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: FULL, height: FULL }, style]}>{ellipse}</Animated.View>
}
