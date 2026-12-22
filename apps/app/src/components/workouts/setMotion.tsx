import { useCallback, useEffect, useLayoutEffect, useRef, type ComponentRef, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { exerciseDone, setProgress, type ActiveSessionExercise } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { FADE_ALWAYS, LYFTR_BAR, SET_MOTION as M } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { LyftrBar } from '../ui/lyftrBar/LyftrBar'
import { BAR_LENGTH, UNIT, type PartIndex } from '../ui/lyftrBar/shape'
import { useLyftrBar } from '../ui/lyftrBar/useLyftrBar'
import { barGone, keepBarSpot } from './barSpot'

// What moves when a set is ticked. Every piece starts from wherever the last one left it, so ticking
// fast never waits for, or stacks up, anything.

type Sets = ActiveSessionExercise['sets']

const outQuad = Easing.out(Easing.quad)
const inQuad = Easing.in(Easing.quad)
const PARTS: readonly PartIndex[] = [0, 1, 2]

const hop = () => withSequence(withTiming(-M.hop.px, { duration: M.hop.upMs, easing: outQuad }), withTiming(0, { duration: M.hop.downMs, easing: inQuad }))

/** A set was just ticked: a firmer one when it was the exercise's last. */
export function setHaptic(sets: Sets) {
  if (exerciseDone(sets)) haptic.success()
  else haptic.commit()
}

/** The check turning over once, like a plate. `turn` it from the person's own tap: rows are keyed by
 *  index, so removing a set flips a neighbour's `completed` without anyone ticking it. */
export function usePlateTurn() {
  const { reduced } = useMotion()
  const at = useSharedValue(1)
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0.08, Math.abs(Math.cos(at.value * Math.PI))) }] }))
  const turn = () => {
    if (reduced) return
    at.value = 0
    at.value = withTiming(1, { duration: M.turnMs, easing: outQuad })
  }
  return { style, turn }
}

interface Change {
  /** One more set is done than before. */
  ticked: boolean
  /** And it was the last one. */
  finished: boolean
}
// Tells ticking from everything else that changes the numbers: a set added or removed, or `id`, another
// exercise in the same place.
function useSetsChange(id: string | number, sets: Sets, then: (change: Change) => void) {
  const { done, total } = setProgress(sets)
  const all = exerciseDone(sets)
  const was = useRef({ id, done, total, all })
  useEffect(() => {
    const before = was.current
    was.current = { id, done, total, all }
    if (before.id === id && before.done === done && before.total === total && before.all === all) return
    const ticked = before.id === id && (done > before.done || (total === 0 && all && !before.all))
    then({ ticked, finished: ticked && all })
    // `then` is read as it is now; only the sets call it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, done, total, all])
}

/** Hops what it holds when the exercise's last set is ticked. */
export function FinishHop({ sets, children }: { sets: Sets; children: ReactNode }) {
  const { reduced } = useMotion()
  const y = useSharedValue(0)
  useSetsChange(0, sets, ({ finished }) => {
    if (finished && !reduced) y.value = hop()
  })
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return <Animated.View style={style}>{children}</Animated.View>
}

const loadOf = (sets: Sets): number => {
  const { done, total } = setProgress(sets)
  return total > 0 ? done / total : exerciseDone(sets) ? 1 : 0
}
// However many sets there are, the last one completes the bar.
export const partOn = (part: PartIndex, load: number) => load * 3 + 1e-6 >= part + 1

const SCALE = M.bar.width / BAR_LENGTH / UNIT
const BOX = { width: M.bar.width + 6, height: 36 }

/** The exercise's sets as the Lyftr barbell, for a screen with one exercise open. A picture: the
 *  numbers beside it say the same. `id` names the exercise, so another one in its place is not
 *  taken for progress. */
export function SetsBar({ id, sets }: { id: string | number; sets: Sets }) {
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const load = loadOf(sets)
  const bar = useLyftrBar(() => ({ x: BOX.width / 2, y: BOX.height / 2, scale: SCALE, outlines: 1, kinds: PARTS.map((i) => (partOn(i, load) ? 1 : 0)), pale: isDark, bend: load }))

  useEffect(() => {
    bar.pale.value = isDark ? 1 : 0
  }, [bar, isDark])

  useSetsChange(id, sets, ({ ticked, finished }) => {
    const fade = { duration: M.bar.partMs, reduceMotion: FADE_ALWAYS }
    for (const i of PARTS) {
      const part = bar.parts[i]
      const on = partOn(i, load)
      if (on) {
        part.kind.value = 1
        part.p.value = 1
      }
      part.opacity.value = withTiming(on ? 1 : 0, fade)
    }
    bar.bendRest.value = load
    if (reduced) {
      bar.bend.value = load
      return
    }
    if (!ticked) {
      bar.bend.value = withTiming(load, { duration: M.bar.swapMs, easing: outQuad })
      return
    }
    bar.bend.value = withSequence(withTiming(load + M.bar.whip, { duration: M.bar.whipMs, easing: outQuad }), withSpring(load, LYFTR_BAR.bend.spring))
    if (finished) bar.hop.value = hop()
    else bar.dip.value = withSequence(withTiming(M.bar.dip, { duration: M.bar.dipInMs, easing: outQuad }), withTiming(0, { duration: M.bar.dipOutMs, easing: outQuad }))
  })

  // For the page that follows the workout. It is in a heading that does not scroll, so where it was
  // laid out is where it is.
  const node = useRef<ComponentRef<typeof View>>(null)
  const keep = useCallback(() => {
    const r = (node.current as { getBoundingClientRect?: () => { x: number; y: number; width: number; height: number } } | null)?.getBoundingClientRect?.()
    if (r?.width) keepBarSpot({ x: r.x + r.width / 2, y: r.y + r.height / 2, scale: SCALE, load })
  }, [load])
  useEffect(keep, [keep])
  useLayoutEffect(() => barGone, [])

  return (
    <View ref={node} collapsable={false} onLayout={keep} testID="sets-bar" style={BOX} pointerEvents="none">
      <LyftrBar bar={bar} outlineScale={SCALE} small />
    </View>
  )
}
