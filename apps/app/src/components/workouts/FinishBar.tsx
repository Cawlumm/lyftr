import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import type { BarPlate } from '../../lib/finished'
import { haptic } from '../../lib/haptics'
import { FINISH_BAR as M } from '../../theme/lyftrMotion'
import { Rod } from '../ui/objects/steel'
import { SET } from './gym/art'
import { Cap, PACKED, START, Stop, Threaded, sizes } from './gym/SetBar'

/** How far down plate `i` has come, 0 to 1, `ms` into the drop; each falls faster as it goes. */
export function dropShare(ms: number, i: number, step: number, takes: number) {
  'worklet'
  return Math.max(0, Math.min(1, (ms - i * step) / takes)) ** 2
}

const SIZE = sizes(true)
// Between two exercises, over the usual gap.
const APART = 7

function Dropping({ source, i, step, left, clock }: { source: number; i: number; step: number; left: number; clock: SharedValue<number> }) {
  // Not there at all until it starts: neither it, nor its shadow on the bar.
  const there = useAnimatedStyle(() => ({ opacity: clock.value > i * step ? 1 : 0 }))
  const falling = useAnimatedStyle(() => {
    const down = dropShare(clock.value, i, step, M.dropMs)
    return { opacity: Math.min(1, down * 3), transform: [{ translateY: -M.dropPx * (1 - down) }] }
  })
  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left, width: SIZE.w, height: SIZE.height }, there]}>
      <Threaded source={source} small falling={falling} />
    </Animated.View>
  )
}

/** The session's own plates, dropping onto the bar one by one once `go`. A tap puts them all on. */
export function FinishBar({ plates, go, still, width, onLast }: {
  plates: BarPlate[]
  go: boolean
  /** Less movement: they are on it from the first frame. */
  still: boolean
  /** The most it may take. */
  width: number
  /** The last plate is on. */
  onLast: () => void
}) {
  const { t } = useTranslation()
  const step = Math.min(M.stepMs, M.mostMs / Math.max(1, plates.length))
  const total = step * (plates.length - 1) + M.dropMs
  const clock = useSharedValue(still ? total + 1 : 0)
  const [on, setOn] = useState(still)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const stop = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  const last = useRef(onLast)
  last.current = onLast
  const done = useCallback(() => { stop(); setOn(true); last.current() }, [])
  useEffect(() => stop, [])
  useEffect(() => {
    if (!go || still || on || timers.current.length) return
    clock.value = withTiming(total, { duration: total, easing: Easing.linear })
    // A haptic as each lands, the last with the mascot's.
    let felt = -M.buzzMs
    timers.current = plates.map((_, i) => {
      const at = i * step + M.dropMs
      if (i === plates.length - 1) return setTimeout(() => { haptic.tap(); done() }, at)
      if (at - felt < M.buzzMs) return undefined
      felt = at
      return setTimeout(haptic.tap, at)
    }).filter((x) => x !== undefined)
  }, [go, still, on, clock, total, step, plates, done])

  if (plates.length === 0) return null
  const gaps = plates.filter((p) => p.apart).length
  const from = START + 12 * SIZE.k
  const room = width - (from - START) - SIZE.w - 8 * SIZE.k - gaps * APART
  const pitch = Math.min(SIZE.w * PACKED * 1.15, room / Math.max(1, plates.length - 1))
  let x = from
  const lefts = plates.map((p, i) => { if (i) x += pitch + (p.apart ? APART : 0); return x })
  const end = x + SIZE.w + 8 * SIZE.k
  return (
    <Pressable
      testID="finish-bar"
      accessibilityRole="image"
      accessibilityLabel={t('workouts.finished.bar', { count: plates.length })}
      onPress={() => {
        if (on || !go) return
        clock.value = total + 1
        haptic.tap()
        done()
      }}
      style={{ alignSelf: 'center', width: end - START, height: SIZE.height }}
    >
      <View pointerEvents="none" style={{ position: 'absolute', left: -START, top: 0, width: end, height: SIZE.height }}>
        <Rod style={{ left: START, width: end - START, top: SIZE.top, height: SIZE.thick }} />
        <Stop small />
        {plates.map((p, i) => <Dropping key={i} source={SET[p.colour]} i={i} step={step} left={lefts[i]} clock={clock} />)}
        <Cap small left={end - 4 * SIZE.k} />
      </View>
    </Pressable>
  )
}
