import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useTranslation } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { FINISH_MOTION as M, LYFTR_BAR } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { HIDDEN } from '../ui/hidden'
import { MASCOT_LIGHT, MASCOT_SHADOW } from '../ui/objects/hues'
import { LyftrBar } from '../ui/lyftrBar/LyftrBar'
import { BAR_LENGTH, BAR_THICKNESS, COLORS, UNIT } from '../ui/lyftrBar/shape'
import { useLyftrBar, type BarValues } from '../ui/lyftrBar/useLyftrBar'
import { SoftEllipse } from '../ui/SoftEllipse'
import { HOLD, LIFT, LIFT_BAR, LIFT_BOX, LIFT_FRAMES, LIFT_TOP, PUMP } from '../ui/brand/liftFrames'
import { lastBarSpot, type BarSpot } from './barSpot'
import { partOn } from './setMotion'

const FIGURE_MAX_H = 236
const FIGURE_H = LIFT_BOX.feet - LIFT_BOX.top
const SHADOW_ROOM = 14
const FALL_MS = M.fall.upMs + M.fall.downMs

const out = Easing.out(Easing.quad)
const inQuad = Easing.in(Easing.quad)

/** What the page follows: how far his drive moves it, px, and the swell of what he celebrates. */
export interface Drive {
  y: SharedValue<number>
  swell: SharedValue<number>
}
export function useDrive(): Drive {
  return { y: useSharedValue(0), swell: useSharedValue(0) }
}

type Node = RefObject<ComponentRef<typeof View> | null>
const rectOf = (node: Node) => (node.current as { getBoundingClientRect?: () => { x: number; y: number; width: number } } | null)?.getBoundingClientRect?.()

/** The workout's bar on its way in. */
export interface Falling {
  bar: BarValues
  spot: BarSpot | null
  /** What it is drawn in, and placed by: the page, because the list he stands in cuts off what leaves it. */
  sky: Node
}
export function useFalling(): Falling {
  const { isDark } = useTheme()
  const [spot] = useState(lastBarSpot)
  const sky = useRef<ComponentRef<typeof View>>(null)
  const bar = useLyftrBar(() => ({ x: 0, y: 0, scale: 1, opacity: 0, kinds: ([0, 1, 2] as const).map((i) => (!spot || partOn(i, spot.load) ? 1 : 0)), pale: isDark, bend: spot?.load ?? 1 }))
  return { bar, spot, sky }
}
// Goes before the list in the page, so it is there to be measured when he is, and drawn over it.
export function FallingBar({ falling }: { falling: Falling }) {
  return (
    <View ref={falling.sky} collapsable={false} pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 1 }]} {...HIDDEN}>
      <LyftrBar bar={falling.bar} outlineScale={1} small />
    </View>
  )
}

/** A block of the page carried by his drive, `share` of the way: less the further it is from him. */
export function Driven({ drive, share, swells = false, children }: { drive: Drive; share: number; swells?: boolean; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: drive.y.value * share }, { scale: swells ? 1 + drive.swell.value : 1 }] }))
  return <Animated.View style={style}>{children}</Animated.View>
}

/** The picture to show: `want`, or the latest before it that has loaded. `loaded` has a bit per frame. */
export function frameUp(want: number, loaded: number): number {
  'worklet'
  let i = want
  while (i > 0 && !(loaded & (1 << i))) i--
  return i
}

function Frame({ index, now, onLoad }: { index: number; now: SharedValue<number>; onLoad: (index: number) => void }) {
  const style = useAnimatedStyle(() => ({ opacity: now.value === index ? 1 : 0 }))
  return <Animated.Image testID={`lift-frame-${index}`} source={LIFT_FRAMES[index]} onLoad={() => onLoad(index)} fadeDuration={0} resizeMode="contain" style={[{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' }, style]} />
}

const SPARKS = 12
// Short strokes thrown off the plates as the bar locks out, upwards and out, never down over the words.
function Spark({ index, at, size, isDark }: { index: number; at: SharedValue<number>; size: number; isDark: boolean }) {
  const angle = -Math.PI * ((index + 0.5) / SPARKS)
  const w = size * (index % 3 === 0 ? 0.085 : 0.055)
  const h = Math.max(3, size * 0.019)
  const style = useAnimatedStyle(() => {
    const s = at.value
    const r = 0.86 + 0.34 * (1 - (1 - s) ** 3)
    return {
      opacity: s > 0 && s < 1 ? 1 : 0,
      transform: [{ translateX: Math.cos(angle) * r * size * 0.54 }, { translateY: Math.sin(angle) * r * size * 0.27 }, { rotate: `${angle}rad` }, { scaleX: Math.max(0.01, Math.sin(Math.PI * s)) }],
    }
  })
  const color = [COLORS.bright, isDark ? COLORS.pale : COLORS.navy, COLORS.dark][index % 3]
  return <Animated.View style={[{ position: 'absolute', left: size * LIFT_TOP.x - w / 2, top: size * LIFT_TOP.y - h / 2, width: w, height: h, borderRadius: h / 2, backgroundColor: color }, style]} />
}

// The buddy really lifting the bar: rendered frames, each shown at its own time. The bar is the
// workout's own, dropped in from where it was; he comes up behind it, lifts it once and holds it, and
// a tap makes him pump it. Sized from the window's height, so the numbers and the next workout stay on
// a short screen.
export function MascotLift({ drive, falling }: { drive: Drive; falling: Falling }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const { height, width } = useWindowDimensions()
  const figure = Math.min(FIGURE_MAX_H, height * (height < 700 ? 0.21 : 0.28), ((width - 24) / (LIFT_BOX.right - LIFT_BOX.left)) * FIGURE_H)
  const size = figure / FIGURE_H
  const glow = size * 1.25
  const shadowW = size * 0.42
  const shadowH = shadowW * 0.16
  const above = size * LIFT_BOX.top
  const light = MASCOT_LIGHT[isDark ? 'dark' : 'light']
  const shadow = MASCOT_SHADOW[isDark ? 'dark' : 'light']

  // One clock for whichever move is playing; which picture is up follows from it.
  const clock = useSharedValue(0)
  const pumping = useSharedValue(false)
  const have = useSharedValue(0)
  const now = useDerivedValue(() => {
    if (reduced) return frameUp(HOLD, have.value)
    const times = pumping.value ? PUMP : LIFT
    let i = 0
    while (i + 1 < times.length && clock.value >= times[i + 1]) i++
    return frameUp(!pumping.value ? i : i === times.length - 1 ? HOLD : HOLD + 1 + i, have.value)
  })
  const spark = useSharedValue(0)
  // The top of the first lift.
  useAnimatedReaction(
    () => !pumping.value && clock.value >= LIFT_BOX.lockoutMs,
    (up, was) => {
      if (!up || was !== false) return
      spark.value = 0
      spark.value = withTiming(1, { duration: M.sparkMs, easing: out })
      scheduleOnRN(haptic.commit)
    },
  )

  const { y: pageY, swell } = drive
  const play = useCallback(
    (pump: boolean) => {
      const times = pump ? PUMP : LIFT
      const end = times[times.length - 1]
      pumping.value = pump
      clock.value = 0
      clock.value = withTiming(end, { duration: end, easing: Easing.linear })
      const D = M.drive
      const { sinkAt, driveAt, share } = pump ? D.pump : { ...D, share: 1 }
      const sinkMs = Math.min(D.sinkMs, driveAt - sinkAt)
      pageY.value = withSequence(
        withDelay(sinkAt, withTiming(D.sink * share, { duration: sinkMs, easing: out })),
        withDelay(driveAt - sinkAt - sinkMs, withTiming(D.up * share, { duration: D.upMs, easing: out })),
        withSpring(0, D.spring),
      )
      swell.value = withDelay(driveAt, withSequence(withTiming(M.swell.by * share, { duration: D.upMs, easing: out }), withSpring(0, M.swell.spring)))
    },
    [clock, pumping, pageY, swell],
  )

  // The pictures: he comes up once the first is there, and lifts once all are. With less than that he
  // stays as far as he got: never an empty space where he was.
  const loaded = useRef(0)
  const [first, setFirst] = useState(false)
  const [all, setAll] = useState(false)
  const onLoad = useCallback(
    (index: number) => {
      // The ref is the count: a shared value read back on this thread can be behind on a phone.
      loaded.current |= 1 << index
      have.value = loaded.current
      if (index === 0) setFirst(true)
      if (loaded.current === (1 << LIFT_FRAMES.length) - 1) setAll(true)
    },
    [have],
  )

  const { bar, spot, sky } = falling
  const root = useRef<ComponentRef<typeof View>>(null)
  const [landed, setLanded] = useState(false)
  const [up, setUp] = useState(false)
  const him = useSharedValue(reduced ? 1 : 0)
  const seen = useSharedValue(reduced ? 1 : 0)

  useLayoutEffect(() => {
    if (reduced) return
    const me = rectOf(root)
    const page = rectOf(sky)
    const left = me && page ? me.x - page.x : 0
    const top = me && page ? me.y - page.y : 0
    const to = { x: left + size * LIFT_BAR.x, y: top + size * LIFT_BAR.y - above, scale: (size * LIFT_BAR.width) / (BAR_LENGTH + BAR_THICKNESS) / UNIT }
    const from = spot && page?.width ? { x: spot.x - page.x, y: spot.y - page.y, scale: spot.scale } : { x: to.x, y: -(page?.y ?? 0) - 60, scale: to.scale }
    const F = M.fall
    bar.x.value = from.x
    bar.y.value = from.y
    bar.scale.value = from.scale
    bar.opacity.value = 1
    bar.x.value = withSpring(to.x, F.x)
    bar.scale.value = withSpring(to.scale, F.scale)
    // Off its place in the workout with a small hop; with no such place it just comes from above.
    bar.y.value = spot
      ? withSequence(withTiming(from.y - F.upPx, { duration: F.upMs, easing: out }), withTiming(to.y, { duration: F.downMs, easing: inQuad }))
      : withTiming(to.y, { duration: FALL_MS, easing: inQuad })
    bar.held.value = withTiming(1, { duration: FALL_MS, easing: inQuad })
    for (const part of bar.parts) {
      if (part.kind.value) continue
      part.kind.value = 1
      part.p.value = 1
      part.opacity.value = withTiming(1, { duration: FALL_MS })
    }
    const L = M.land
    bar.bendRest.value = LIFT_BAR.bend
    bar.bend.value = withSequence(withTiming(LIFT_BAR.bend, { duration: FALL_MS }), withTiming(LIFT_BAR.bend + L.whip, { duration: L.whipMs, easing: out }), withSpring(LIFT_BAR.bend, LYFTR_BAR.bend.spring))
    bar.dip.value = withDelay(FALL_MS, withSequence(withTiming(L.dip, { duration: L.dipInMs, easing: out }), withTiming(0, { duration: L.dipOutMs, easing: out })))
    const id = setTimeout(() => {
      haptic.tap()
      setLanded(true)
    }, FALL_MS)
    return () => clearTimeout(id)
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (reduced || !landed || !first) return
    seen.value = withTiming(1, { duration: M.rise.fadeMs })
    him.value = withSpring(1, M.rise.spring)
    // The bar in his hands is pale in both themes; it turns once he is behind it, where pale shows.
    bar.pale.value = withDelay(M.rise.fadeMs, withTiming(1, { duration: M.rise.swapAt - M.rise.fadeMs }))
    bar.opacity.value = withDelay(M.rise.swapAt, withTiming(0, { duration: M.rise.swapMs }))
    const id = setTimeout(() => setUp(true), M.liftAfter)
    return () => clearTimeout(id)
  }, [reduced, landed, first, seen, him, bar])

  const lifted = useRef(false)
  useEffect(() => {
    if (!up || !all || lifted.current) return
    lifted.current = true
    play(false)
  }, [up, all, play])

  const figureStyle = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ scaleY: M.rise.from + (1 - M.rise.from) * him.value }] }))
  const shadowStyle = useAnimatedStyle(() => ({ opacity: seen.value }))
  const again = () => {
    if (reduced || !lifted.current || now.value !== HOLD) return
    haptic.tap()
    play(true)
  }
  return (
    <Pressable ref={root} collapsable={false} onPress={again} accessibilityRole="image" accessibilityLabel={t('workouts.finished.mascot')} testID="mascot-lift" style={{ width: size, height: figure + SHADOW_ROOM, alignSelf: 'center', zIndex: 1 }}>
      <SoftEllipse width={glow} height={glow} color={light.color} opacity={light.opacity} style={{ left: (size - glow) / 2, top: (figure - glow) / 2 }} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, shadowStyle]}>
        <SoftEllipse width={shadowW} height={shadowH} color={shadow.color} opacity={shadow.lift} style={{ left: (size - shadowW) / 2, top: figure - shadowH * 0.6 }} />
      </Animated.View>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: -above, width: size, height: size }}>
        {reduced ? null : Array.from({ length: SPARKS }, (_, i) => <Spark key={i} index={i} at={spark} size={size} isDark={isDark} />)}
        {/* Up from behind the bar: it is the line he grows from. */}
        <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: `50% ${LIFT_BAR.y * 100}%` }, figureStyle]}>
          {LIFT_FRAMES.map((_, i) => <Frame key={i} index={i} now={now} onLoad={onLoad} />)}
        </Animated.View>
      </View>
    </Pressable>
  )
}
