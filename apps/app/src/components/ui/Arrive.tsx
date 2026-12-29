import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { FADE_ALWAYS, STEP_MOTION as M } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'

const fade = Easing.out(Easing.quad)

/** How the screen or step a block belongs to is coming or going. Null: it is simply there. */
export interface Layer {
  leaving: boolean
  /** 1 forward, -1 back. */
  dir: 1 | -1
  /** Nothing was answered: hardly any movement. */
  quiet: boolean
  /** It arrives with a move; false for the one that was opened on. */
  arrives: boolean
  /** ms before its first block sets off. */
  delay: number
  /** The step on the other side has a button too, so the header and footer just change. */
  keepsChrome: boolean
}
export const LayerContext = createContext<Layer | null>(null)
export const useLayer = () => useContext(LayerContext)

export const ArrivingContext = createContext<SharedValue<number> | null>(null)
/** How far the block around this still has to travel, px. */
export const useArriving = () => useContext(ArrivingContext)

// One block of a screen arriving: it fades in and springs up into place, `at` its turn in reading
// order. It is there, and takes taps, from the first frame. Outside a moving one it is a plain view.
export function Arrive({ at, delay, fadeMs = M.arrive.fadeMs, fill = false, children, className }: { at: number; /** Its own start, ms, in place of its turn's. */ delay?: number; fadeMs?: number; /** Takes the height its parent gives it. */ fill?: boolean; children: ReactNode; className?: string }) {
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
    opacity.value = withDelay(start.wait, withTiming(1, { duration: fadeMs, easing: fade }))
    y.value = withDelay(start.wait, start.quiet ? withTiming(0, { duration: M.quiet.ms, easing: fade }) : withSpring(0, M.arrive.spring))
  }, [start, reduced, fadeMs, opacity, y])

  const moving = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }] }))
  return (
    <ArrivingContext.Provider value={y}>
      <Animated.View style={fill ? [{ flex: 1 }, moving] : moving}>{className ? <View className={className}>{children}</View> : children}</Animated.View>
    </ArrivingContext.Provider>
  )
}
