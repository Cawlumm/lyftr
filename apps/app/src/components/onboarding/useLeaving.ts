import { useEffect, useRef } from 'react'
import { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { FADE_ALWAYS, STEP_MOTION as M } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { useLayer } from '../ui/Arrive'

const fade = Easing.out(Easing.quad)

/** The body of a step as it leaves: gone quickly, up when going on and down when going back. */
export function useLeaving() {
  const layer = useLayer()
  const { reduced } = useMotion()
  const opacity = useSharedValue(1)
  const y = useSharedValue(0)
  const left = useRef(false)
  const leaving = layer?.leaving ?? false
  const by = layer ? (layer.quiet ? -M.quiet.y : M.out.y) * layer.dir : 0
  useEffect(() => {
    if (leaving === left.current) return
    left.current = leaving
    const ms = reduced ? M.reduced.outMs : M.out.ms
    opacity.value = withTiming(leaving ? 0 : 1, { duration: ms, easing: fade, reduceMotion: FADE_ALWAYS })
    if (!reduced) y.value = withTiming(leaving ? by : 0, { duration: ms, easing: fade })
  }, [leaving, by, reduced, opacity, y])
  return useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }] }))
}

/** The header and the button: they stay where they are from question to question, and only fade
 *  when the step on the other side has none. */
export function useChrome() {
  const layer = useLayer()
  const leaving = layer?.leaving ?? false
  const keeps = layer?.keepsChrome ?? true
  const opacity = useSharedValue(layer?.arrives && !keeps ? 0 : 1)
  useEffect(() => {
    if (keeps) opacity.value = leaving ? 0 : 1
    else opacity.value = withTiming(leaving ? 0 : 1, { duration: leaving ? M.chromeOutMs : M.chromeMs, easing: fade, reduceMotion: FADE_ALWAYS })
  }, [leaving, keeps, opacity])
  return useAnimatedStyle(() => ({ opacity: opacity.value }))
}
