import { useEffect } from 'react'
import { Image, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { BRAND_IMAGES } from '../ui/brand'
import { useMotion } from '../../lib/useMotion'
import { TOWER_DROP } from '../../theme/lyftrMotion'
import { PLANK } from '../dashboard/rackArt'
import type { TowerLayout } from './liftLayout'

const MASCOT = 138
const GROUND = 22

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

function Plate({ at, order, fall }: { at: TowerLayout['plates'][number]; order: number; fall: boolean }) {
  const { reduced } = useMotion()
  const y = useSharedValue(0)
  useEffect(() => {
    if (!fall || reduced || order >= TOWER_DROP.plates) return
    y.value = -TOWER_DROP.from
    y.value = withDelay(TOWER_DROP.delayMs + (TOWER_DROP.plates - 1 - order) * TOWER_DROP.stepMs, withSpring(0, TOWER_DROP.spring))
  }, [fall, reduced, order, y])
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h }, moving]}>
      <Image source={at.image} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
    </Animated.View>
  )
}

/** A year in review's stack: a plate for a week, the newest on top, on the same board as the rack. */
export function Tower({ layout, width, fall }: {
  layout: TowerLayout
  width: number
  /** True once it has come into sight. */
  fall: boolean
}) {
  const { plates, height } = layout
  return (
    <View style={{ height, width }}>
      <View {...HIDDEN} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        {/* Bottom first, so each plate lies on the one under it. */}
        {plates.map((p, order) => ({ p, order })).reverse().map(({ p, order }) => (
          <Plate key={plates.length - order} at={p} order={order} fall={fall} />
        ))}
      </View>
      <LinearGradient pointerEvents="none" colors={PLANK} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: GROUND }} />
      <Image source={BRAND_IMAGES.mascotLookup} {...HIDDEN} alt="" resizeMode="contain" style={{ position: 'absolute', right: 0, bottom: -8, width: MASCOT, height: MASCOT, pointerEvents: 'none' }} />
    </View>
  )
}
