import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useTranslation } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { SoftEllipse } from '../auth/SoftEllipse'
import { HOLD, LIFT, LIFT_BOX, LIFT_FRAMES, PUMP } from '../ui/brand/liftFrames'

const FIGURE_MAX_H = 236
const FIGURE_H = LIFT_BOX.feet - LIFT_BOX.top
const SHADOW_ROOM = 14
// Long enough to see him standing with the weight before he goes.
const START_AFTER = 450
// A picture that never loads must not leave him waiting: then he is simply shown holding it.
const GIVE_UP_AFTER = 2500

const buzzUp = () => haptic.commit()

function Frame({ index, now, onLoad }: { index: number; now: SharedValue<number>; onLoad: () => void }) {
  const style = useAnimatedStyle(() => ({ opacity: now.value === index ? 1 : 0 }))
  return <Animated.Image source={LIFT_FRAMES[index]} onLoad={onLoad} fadeDuration={0} resizeMode="contain" style={[{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' }, style]} />
}

// The buddy really lifting the bar: rendered frames, each shown at its own time. He lifts once when
// the screen opens and holds it; a tap makes him pump it. Sized from the window's height, so the
// numbers and the next workout stay on a short screen.
export function MascotLift() {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const { height, width } = useWindowDimensions()
  const figure = Math.min(FIGURE_MAX_H, height * (height < 700 ? 0.21 : 0.28), ((width - 24) / (LIFT_BOX.right - LIFT_BOX.left)) * FIGURE_H)
  const size = figure / FIGURE_H
  const glow = size * 1.25
  const shadowW = size * 0.42
  const shadowH = shadowW * 0.16

  // One clock for whichever move is playing; which picture is up follows from it.
  const clock = useSharedValue(0)
  const pumping = useSharedValue(false)
  const now = useDerivedValue(() => {
    if (reduced) return HOLD
    const times = pumping.value ? PUMP : LIFT
    let i = 0
    while (i + 1 < times.length && clock.value >= times[i + 1]) i++
    if (!pumping.value) return i
    return i === times.length - 1 ? HOLD : HOLD + 1 + i
  })
  // The top of the first lift.
  useAnimatedReaction(
    () => !pumping.value && clock.value >= LIFT_BOX.lockoutMs,
    (up, was) => {
      if (up && was === false) scheduleOnRN(buzzUp)
    },
  )

  const play = useCallback(
    (pump: boolean) => {
      const end = (pump ? PUMP : LIFT)[(pump ? PUMP : LIFT).length - 1]
      pumping.value = pump
      clock.value = 0
      clock.value = withTiming(end, { duration: end, easing: Easing.linear })
    },
    [clock, pumping],
  )

  const loaded = useRef(0)
  const started = useRef(false)
  const [ready, setReady] = useState(false)
  const start = useCallback(() => {
    if (started.current) return
    started.current = true
    setReady(true)
  }, [])
  const onLoad = useCallback(() => {
    if (++loaded.current >= LIFT_FRAMES.length) start()
  }, [start])
  useEffect(() => {
    const giveUp = setTimeout(start, GIVE_UP_AFTER)
    return () => clearTimeout(giveUp)
  }, [start])
  useEffect(() => {
    if (!ready || reduced) return
    const go = setTimeout(() => play(false), START_AFTER)
    return () => clearTimeout(go)
  }, [ready, reduced, play])

  const again = () => {
    if (reduced || !ready || now.value !== HOLD) return
    haptic.tap()
    play(true)
  }
  return (
    <Pressable onPress={again} accessibilityRole="image" accessibilityLabel={t('workouts.finished.mascot')} testID="mascot-lift" style={{ width: size, height: figure + SHADOW_ROOM, alignSelf: 'center' }}>
      <SoftEllipse width={glow} height={glow} color={isDark ? '#22B8CF' : '#FFFFFF'} opacity={isDark ? 0.2 : 0.6} style={{ left: (size - glow) / 2, top: (figure - glow) / 2 }} />
      <SoftEllipse width={shadowW} height={shadowH} color={isDark ? '#000000' : '#143C6E'} opacity={isDark ? 0.5 : 0.22} style={{ left: (size - shadowW) / 2, top: figure - shadowH * 0.6 }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: -size * LIFT_BOX.top, width: size, height: size }}>
        {LIFT_FRAMES.map((_, i) => <Frame key={i} index={i} now={now} onLoad={onLoad} />)}
      </View>
    </Pressable>
  )
}
