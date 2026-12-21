import { useEffect, useRef } from 'react'
import { Platform, useWindowDimensions, View } from 'react-native'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated'
import * as Haptics from 'expo-haptics'
import { EASING } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { BUILDING_IMAGES } from './buildingImages'
import { furthestPhase, stageToPlates, type BuildPhase } from './buildingStage'

export const PLATE_MS = 340
const STAGGER_MS = 40
const FIRST_PLATE_DELAY_MS = 120
export const LIFT_MS = 220
export const SETTLE_MS = 160
const LIFT_PX = 8
// Plates start off the bar end and slide along it. Fractions of the bar width, measured on the
// 1024px layers: the bar ends at x=40, a large plate's outer edge settles at 248 and a small
// one's at 177, so each starts with its inner edge at the bar end.
const LARGE_TRAVEL = 0.2
const SMALL_TRAVEL = 0.134
const FADE_IN = 0.6

const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }

type LayerName = keyof typeof BUILDING_IMAGES

function Layer({ name, side, delay, reduced, travel }: { name: LayerName; side: -1 | 1; delay: number; reduced: boolean; travel: number }) {
  const progress = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    progress.value = reduced ? 1 : withDelay(delay, withTiming(1, { duration: PLATE_MS, easing: EASING.enter }))
    return () => cancelAnimation(progress)
  }, [reduced, delay, progress])
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value / FADE_IN),
    transform: [{ translateX: (1 - progress.value) * travel * side }],
  }))
  return (
    <Animated.Image
      testID={`building-${name}`}
      source={BUILDING_IMAGES[name]}
      resizeMode="contain"
      style={[{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }, style]}
    />
  )
}

function liftNotice() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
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

// The bar being loaded while the plan is built. Purely a picture of `phase`: plates go on as the
// request reaches each line and stay on if it fails. Decorative, so hidden from screen readers;
// the step lines beside it are the progress.
export function BuildingBar({ phase }: { phase: BuildPhase }) {
  const { reduced } = useMotion()
  const { width: screenWidth } = useWindowDimensions()
  const width = Math.min(screenWidth - 48, 360)
  const reached = useRef(phase)
  reached.current = furthestPhase(reached.current, phase)
  const plates = stageToPlates(reached.current)

  const enter = useSharedValue(reduced ? 1 : 0)
  const lift = useSharedValue(0)
  useEffect(() => {
    if (reduced) enter.value = 1
    else enter.value = withTiming(1, { duration: PLATE_MS, easing: EASING.enter })
    return () => {
      cancelAnimation(enter)
      cancelAnimation(lift)
    }
  }, [reduced, enter, lift])

  const done = phase === 'done'
  useEffect(() => {
    if (!done) return
    liftNotice()
    if (reduced) return
    lift.value = withSequence(withTiming(-LIFT_PX, { duration: LIFT_MS, easing: EASING.enter }), withTiming(0, { duration: SETTLE_MS, easing: EASING.standard }))
  }, [done, reduced, lift])

  const style = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: lift.value + (1 - enter.value) * 6 }],
  }))

  return (
    <View testID="building-bar-box" style={{ width, aspectRatio: 2, alignSelf: 'center' }} {...HIDDEN}>
      <Animated.View style={[{ width: '100%', height: '100%' }, style]}>
        <Animated.Image testID="building-bar" source={BUILDING_IMAGES.bar} resizeMode="contain" style={{ position: 'absolute', width: '100%', height: '100%' }} />
        {plates.large ? (
          <>
            <Layer name="largeLeft" side={-1} delay={FIRST_PLATE_DELAY_MS} reduced={reduced} travel={width * LARGE_TRAVEL} />
            <Layer name="largeRight" side={1} delay={FIRST_PLATE_DELAY_MS + STAGGER_MS} reduced={reduced} travel={width * LARGE_TRAVEL} />
          </>
        ) : null}
        {plates.small ? (
          <>
            <Layer name="smallLeft" side={-1} delay={0} reduced={reduced} travel={width * SMALL_TRAVEL} />
            <Layer name="smallRight" side={1} delay={STAGGER_MS} reduced={reduced} travel={width * SMALL_TRAVEL} />
          </>
        ) : null}
      </Animated.View>
    </View>
  )
}
