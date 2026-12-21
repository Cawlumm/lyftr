import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated'
import { STEP_MOTION } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { Arrive, useLayer } from '../ui/Arrive'
import { rectIn, useStage, type ViewNode } from './stage'

const M = STEP_MOTION.card
const fade = Easing.out(Easing.quad)

const ArrivingContext = createContext(false)

// The first workout opening out of the app icon the bar landed as: the card starts where the tile
// is, as wide as it is, and follows the bar up; its rows fill in and what is below comes last.
// Opened any other way (a reload, reduced motion) it is the plain page.
export function PlanArrival({ card, children }: { card: ReactNode; children: ReactNode }) {
  const stage = useStage()
  const layer = useLayer()
  const { reduced } = useMotion()
  const icon = useRef(layer?.arrives && !reduced ? stage?.card() ?? null : null).current
  const node = useRef<ViewNode>(null)
  const y = useSharedValue(0)
  const scale = useSharedValue(1)
  const opacity = useSharedValue(0)
  const rest = useSharedValue(0)
  const root = stage?.root

  useLayoutEffect(() => {
    if (!icon || !root) return
    const at = rectIn(root, node)
    if (at) {
      scale.value = icon.width / at.width
      scale.value = withDelay(M.scaleDelay, withSpring(1, M.scale))
      y.value = icon.top - at.y
      y.value = withDelay(M.yDelay, withSpring(0, M.y))
    }
    opacity.value = withDelay(10, withTiming(1, { duration: M.fadeMs, easing: fade }))
    rest.value = withDelay(M.restDelay, withTiming(1, { duration: 150, easing: fade }))
  }, [icon, root, y, scale, opacity, rest])

  const cardStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }, { scale: scale.value }] }))
  const restStyle = useAnimatedStyle(() => ({ opacity: rest.value, transform: [{ translateY: y.value }] }))
  if (!icon) {
    return (
      <Arrive at={1}>
        {card}
        {children}
      </Arrive>
    )
  }
  return (
    <ArrivingContext.Provider value>
      <View>
        <View ref={node} collapsable={false}>
          <Animated.View style={[{ transformOrigin: 'top' }, cardStyle]}>{card}</Animated.View>
        </View>
        <Animated.View style={restStyle}>{children}</Animated.View>
      </View>
    </ArrivingContext.Provider>
  )
}

/** One exercise of the arriving card, filling in on its turn. */
export function PlanRow({ index, children }: { index: number; children: ReactNode }) {
  const arriving = useContext(ArrivingContext)
  const start = useRef(arriving).current
  const at = useSharedValue(start ? 0 : 1)
  useLayoutEffect(() => {
    if (start) at.value = withDelay(M.rows[Math.min(index, M.rows.length - 1)], withSpring(1, M.rowSpring))
  }, [start, index, at])
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, at.value), transform: [{ translateY: M.rowY * (1 - at.value) }] }))
  return <Animated.View style={style}>{children}</Animated.View>
}
