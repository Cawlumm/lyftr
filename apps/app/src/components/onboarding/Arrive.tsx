import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { FADE_ALWAYS, STEP_MOTION as M } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { useLayer } from './stage'

const fade = Easing.out(Easing.quad)

export const ArrivingContext = createContext<SharedValue<number> | null>(null)
/** How far the block around this still has to travel, px. */
export const useArriving = () => useContext(ArrivingContext)

// One block of a step arriving: it fades in and springs up into place, `at` its turn in reading
// order. It is there, and takes taps, from the first frame. Outside a moving step it is a plain view.
export function Arrive({ at, delay, children, className }: { at: number; /** Its own start, ms, in place of its turn's. */ delay?: number; children: ReactNode; className?: string }) {
  const layer = useLayer()
  const { reduced } = useMotion()
  const n = Math.min(at, M.arrive.y.length - 1)
  // Read once: a block arrives when it mounts and never again.
  const start = useRef(layer?.arrives ? { from: reduced ? 0 : (layer.quiet ? M.quiet.y : M.arrive.y[n]) * layer.dir, quiet: layer.quiet, wait: (delay ?? (layer.quiet ? M.quiet.delay : M.arrive.delay[n])) + layer.delay } : null).current
  const opacity = useSharedValue(start ? 0 : 1)
  const y = useSharedValue(start?.from ?? 0)

  useEffect(() => {
    if (!start) return
    if (reduced) {
      opacity.value = withDelay(M.reduced.delay, withTiming(1, { duration: M.reduced.inMs, reduceMotion: FADE_ALWAYS }), FADE_ALWAYS)
      return
    }
    opacity.value = withDelay(start.wait, withTiming(1, { duration: M.arrive.fadeMs, easing: fade }))
    y.value = withDelay(start.wait, start.quiet ? withTiming(0, { duration: M.quiet.ms, easing: fade }) : withSpring(0, M.arrive.spring))
  }, [start, reduced, opacity, y])

  const moving = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }] }))
  return (
    <ArrivingContext.Provider value={y}>
      <Animated.View style={moving}>{className ? <View className={className}>{children}</View> : children}</Animated.View>
    </ArrivingContext.Provider>
  )
}
