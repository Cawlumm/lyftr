import { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { ENTRANCE_MOTION as M } from '../../../theme/lyftrMotion'
import { ENTRANCE_EVENTS as E } from './entranceEvents'

// What the page does as he comes in, off the same clock as his pictures. Every move starts and ends at
// nothing, so before the clock runs and after it the page is as it always is.

/** How far through a window of `ms` from `start` the clock is; 0 outside it. */
export function through(clock: number, start: number, ms: number): number {
  'worklet'
  const k = (clock - start) / ms
  return k > 0 && k < 1 ? k : 0
}

export function headlineAt(clock: number) {
  'worklet'
  const { hopPx, hopMs, nudgePx, nudgeMs } = M.headline
  const hop = through(clock, E.landMs, hopMs)
  const nudge = through(clock, E.skidMs, nudgeMs)
  return {
    x: nudgePx * Math.sin(nudge * Math.PI * 2) * (1 - nudge) * 1.6,
    y: -hopPx * Math.sin(hop * Math.PI * 3) * (1 - hop) * (1 - hop) * 1.6,
  }
}

export function bloomAt(clock: number) {
  'worklet'
  const { ms, rise, from, to } = M.bloom
  const k = through(clock, E.hiMs, ms)
  return { opacity: k === 0 ? 0 : k < rise ? k / rise : 1 - (k - rise) / (1 - rise), scale: from + (to - from) * k }
}

export function useHeadlineReaction(clock: SharedValue<number>) {
  return useAnimatedStyle(() => {
    const at = headlineAt(clock.value)
    return { transform: [{ translateX: at.x }, { translateY: at.y }] }
  })
}

export function useBloomReaction(clock: SharedValue<number>) {
  return useAnimatedStyle(() => {
    const at = bloomAt(clock.value)
    return { opacity: at.opacity, transform: [{ scale: at.scale }] }
  })
}
