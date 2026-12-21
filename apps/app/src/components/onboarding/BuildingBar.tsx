import { useEffect } from 'react'
import { Platform, useWindowDimensions, View } from 'react-native'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, type WithSpringConfig } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import * as Haptics from 'expo-haptics'
import { EASING } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { BUILDING_IMAGES } from './buildingImages'
import { BEAT, plateIsOn, type Beat, type PlateName } from './buildingStage'

export const SETTLE_MS = 260
export const LIFT_MS = 240
export const LIFT_SETTLE_MS = 180
const LIFT_PX = 10
const BREATH = 1.015
const BREATH_MS = 175
const DIP_IN_MS = 60
const DIP_OUT_MS = 120
const GLINT_MS = 220
const REDUCED_FADE_MS = 120

// The layers share one 768x384 canvas, so a plate's place on the bar is a fraction of it. Travel
// starts a plate with its inner edge at the bar end (bar ends at x=30 of 768; large plates sit
// 128-186 and 582-640, small 93-133 and 635-675), the box is the plate's own rectangle for the glint.
const CANVAS = { w: 768, h: 384 }
interface PlateSpec {
  beat: Beat
  side: -1 | 1
  travel: number
  delay: number
  seatMs: number
  dip: number
  spring: WithSpringConfig
  box: { x: number; y: number; w: number; h: number }
}
const LARGE_SPRING: WithSpringConfig = { damping: 14, stiffness: 220, mass: 1 }
// Lighter plates: stiffer and a little more damped, so the spring is shorter.
const SMALL_SPRING: WithSpringConfig = { damping: 18, stiffness: 300, mass: 1 }
export const PLATES: Record<PlateName, PlateSpec> = {
  largeLeft: { beat: BEAT.largeLeft, side: -1, travel: 156 / CANVAS.w, delay: 0, seatMs: 160, dip: 3, spring: LARGE_SPRING, box: { x: 128, y: 30, w: 58, h: 324 } },
  largeRight: { beat: BEAT.largeRight, side: 1, travel: 156 / CANVAS.w, delay: 90, seatMs: 160, dip: 3, spring: LARGE_SPRING, box: { x: 582, y: 30, w: 58, h: 324 } },
  smallLeft: { beat: BEAT.smallLeft, side: -1, travel: 103 / CANVAS.w, delay: 0, seatMs: 140, dip: 2, spring: SMALL_SPRING, box: { x: 93, y: 85, w: 40, h: 214 } },
  smallRight: { beat: BEAT.smallRight, side: 1, travel: 103 / CANVAS.w, delay: 70, seatMs: 140, dip: 2, spring: SMALL_SPRING, box: { x: 635, y: 85, w: 40, h: 214 } },
}
const PLATE_ORDER: PlateName[] = ['largeLeft', 'largeRight', 'smallLeft', 'smallRight']
const DROP_PX = 10

const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }

function notify() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
  )
}
function thud() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
}

// A thin white band that crosses the plate as it seats. A clipped box the plate's own size, the
// band inside it moves with transform and opacity only.
function Glint({ name, spec, boxWidth }: { name: PlateName; spec: PlateSpec; boxWidth: number }) {
  const k = boxWidth / CANVAS.w
  const h = spec.box.h * k
  const sweep = useSharedValue(0)
  useEffect(() => {
    sweep.value = withDelay(spec.delay + spec.seatMs - 40, withTiming(1, { duration: GLINT_MS, easing: EASING.standard }))
    return () => cancelAnimation(sweep)
  }, [spec, sweep])
  const style = useAnimatedStyle(() => ({
    opacity: sweep.value > 0 && sweep.value < 1 ? 1 : 0,
    transform: [{ translateY: -h * 0.4 + sweep.value * h * 1.4 }],
  }))
  return (
    <View
      testID={`building-glint-${name}`}
      pointerEvents="none"
      style={{ position: 'absolute', left: spec.box.x * k, top: spec.box.y * k, width: spec.box.w * k, height: h, borderRadius: 5 * k, overflow: 'hidden' }}
    >
      <Animated.View style={[{ width: '100%', height: h * 0.4 }, style]}>
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0)']} style={{ flex: 1 }} />
      </Animated.View>
    </View>
  )
}

// One plate: drops in from beyond the bar end, slightly above, on a spring that overshoots a
// touch, with a glint as it seats. Reduced motion: it appears where it belongs, opacity only.
function Plate({ name, boxWidth, reduced }: { name: PlateName; boxWidth: number; reduced: boolean }) {
  const spec = PLATES[name]
  const tx = useSharedValue(reduced ? 0 : spec.side * spec.travel * boxWidth)
  const ty = useSharedValue(reduced ? 0 : -DROP_PX)
  const opacity = useSharedValue(0)
  useEffect(() => {
    if (reduced) {
      opacity.value = withTiming(1, { duration: REDUCED_FADE_MS, easing: EASING.enter })
    } else {
      opacity.value = withDelay(spec.delay, withTiming(1, { duration: 90, easing: EASING.enter }))
      tx.value = withDelay(spec.delay, withSpring(0, spec.spring))
      ty.value = withDelay(spec.delay, withSpring(0, spec.spring))
    }
    return () => {
      cancelAnimation(opacity)
      cancelAnimation(tx)
      cancelAnimation(ty)
    }
  }, [reduced, spec, opacity, tx, ty])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateX: tx.value }, { translateY: ty.value }] }))
  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }, style]}>
      <Animated.Image testID={`building-${name}`} source={BUILDING_IMAGES[name]} resizeMode="contain" style={{ position: 'absolute', width: '100%', height: '100%' }} />
      {reduced ? null : <Glint name={name} spec={spec} boxWidth={boxWidth} />}
    </Animated.View>
  )
}

// The bare shape held in the bar's place while its pictures load, same box so nothing moves
// when the bar arrives.
export function BuildingBarSkeleton() {
  const { width: screenWidth } = useWindowDimensions()
  const width = Math.min(screenWidth - 48, 360)
  return (
    <View testID="building-bar-skeleton" style={{ width, aspectRatio: 2, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }} {...HIDDEN}>
      <View style={{ width: '86%', height: '9%', borderRadius: 999, backgroundColor: 'rgba(127,127,127,0.16)' }} />
    </View>
  )
}

// The bar being loaded while the plan is built: a picture of `beat`, the same number the caption
// under it is drawn from. Each plate drops on in its beat and the whole bar takes the weight (a
// small dip), then it breathes, and one lift ends it. Decorative, so hidden from screen readers;
// the caption beneath is the announcement.
export function BuildingBar({ beat }: { beat: Beat }) {
  const { reduced } = useMotion()
  const { width: screenWidth } = useWindowDimensions()
  const width = Math.min(screenWidth - 48, 360)

  const enter = useSharedValue(reduced ? 1 : 0)
  const dip = useSharedValue(0)
  const breath = useSharedValue(1)
  const lift = useSharedValue(0)
  useEffect(() => {
    if (reduced) enter.value = 1
    else enter.value = withTiming(1, { duration: SETTLE_MS, easing: EASING.enter })
    return () => {
      cancelAnimation(enter)
      cancelAnimation(dip)
      cancelAnimation(breath)
      cancelAnimation(lift)
    }
  }, [reduced, enter, dip, breath, lift])

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const plate = PLATE_ORDER.find((n) => PLATES[n].beat === beat)
    if (plate && !reduced) {
      const spec = PLATES[plate]
      const seat = spec.delay + spec.seatMs
      dip.value = withDelay(
        seat,
        withSequence(withTiming(spec.dip, { duration: DIP_IN_MS, easing: EASING.enter }), withTiming(0, { duration: DIP_OUT_MS, easing: EASING.standard }))
      )
      timers.push(setTimeout(thud, seat))
    } else if (beat === BEAT.hold && !reduced) {
      breath.value = withSequence(withTiming(BREATH, { duration: BREATH_MS, easing: EASING.standard }), withTiming(1, { duration: BREATH_MS, easing: EASING.standard }))
    } else if (beat === BEAT.lift) {
      notify()
      if (!reduced) {
        lift.value = withSequence(withTiming(-LIFT_PX, { duration: LIFT_MS, easing: EASING.enter }), withTiming(0, { duration: LIFT_SETTLE_MS, easing: EASING.standard }))
      }
    }
    return () => timers.forEach(clearTimeout)
  }, [beat, reduced, dip, breath, lift])

  const style = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: dip.value + lift.value }, { scale: (0.96 + 0.04 * enter.value) * breath.value }],
  }))

  return (
    <View testID="building-bar-box" style={{ width, aspectRatio: 2, alignSelf: 'center' }} {...HIDDEN}>
      <Animated.View testID="building-bar-body" style={[{ width: '100%', height: '100%' }, style]}>
        <Animated.Image testID="building-bar" source={BUILDING_IMAGES.bar} resizeMode="contain" style={{ position: 'absolute', width: '100%', height: '100%' }} />
        {PLATE_ORDER.filter((n) => plateIsOn(n, beat)).map((n) => (
          <Plate key={n} name={n} boxWidth={width} reduced={reduced} />
        ))}
      </Animated.View>
    </View>
  )
}
