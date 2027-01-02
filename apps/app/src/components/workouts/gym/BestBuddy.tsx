import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated'
import { GYM_MOMENT } from '../../../theme/lyftrMotion'
import { useTheme } from '../../../theme/useTheme'
import { MASCOT_SHADOW } from '../../ui/objects/hues'
import { SoftEllipse } from '../../ui/SoftEllipse'
import { AIR, IDLE, Mascot } from '../../mascot'

const SIZE = 104
/** He waits until the plates rest: the superset's two are still passing each other as the cream one turns. */
export const BUDDY_WAIT_MS = GYM_MOMENT.hop.ms + 80
const CHEER = { move: 'cheer', key: 'best' } as const

export function BestBuddy() {
  const up = useSharedValue(0)
  const rise = useSharedValue(0)
  const ground = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - (rise.value / SIZE) * 2.6), transform: [{ scaleX: Math.max(0.5, 1 - (rise.value / SIZE) * 1.8) }] }))
  const { isDark } = useTheme()
  const shade = MASCOT_SHADOW[isDark ? 'dark' : 'light']
  useEffect(() => { up.value = withDelay(BUDDY_WAIT_MS, withSpring(1, GYM_MOMENT.best.bounce)) }, [up])
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, up.value * 3), transform: [{ translateY: (1 - up.value) * SIZE * 0.6 }] }))
  return (
    <View testID="gym-best-buddy" pointerEvents="none" style={{ position: 'absolute', right: -6, bottom: -4, zIndex: 1 }}>
      <Animated.View style={style}>
        <Animated.View style={[{ position: 'absolute', left: SIZE * 0.22, top: SIZE * 0.89, width: SIZE * 0.56, height: SIZE * 0.12 }, ground]}>
          <SoftEllipse width={SIZE * 0.56} height={SIZE * 0.12} color={shade.color} opacity={shade.lift + 0.2} style={{ left: 0, top: 0 }} />
        </Animated.View>
        <Mascot pose="mascotBuddy" size={SIZE} idle={IDLE.none} play={CHEER} air={AIR.best} rise={rise} />
      </Animated.View>
    </View>
  )
}
