import { useCallback, useEffect, useRef, useState } from 'react'
import { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { WELCOME_MOTION as M } from '../../theme/lyftrMotion'

const out = Easing.out(Easing.quad)
const into = Easing.in(Easing.quad)

/**
 * The buddy's jumps on Welcome: up into the screen once his picture is there, and a hop when he is
 * tapped. `from` is how far below his place he starts, px; `size` his picture; `arrives` is false when
 * he is already on the screen, or walks in from the next one. `wait` holds the jump back, and `stand`
 * puts him in his place without it: both for his entrance.
 */
export function useBuddyJump({ size, from, arrives, wait = false }: { size: number; from: number; arrives: boolean; wait?: boolean }) {
  const { reduced } = useMotion()
  const jumps = arrives && !reduced
  // 1 is out of sight under the ground, 0 on it, and less than 0 in the air, in shares of his picture.
  const height = useSharedValue(jumps ? 1 : 0)
  const squash = useSharedValue(0)
  const lean = useSharedValue(0)
  const grounded = useSharedValue(jumps ? 0 : 1)
  const [ready, setReady] = useState(!jumps)
  const onLoad = useCallback(() => setReady(true), [])
  const side = useRef(1)

  // A picture that never loads must not leave the taps waiting for it.
  useEffect(() => {
    const id = setTimeout(onLoad, M.giveUpMs)
    return () => clearTimeout(id)
  }, [onLoad])

  useEffect(() => {
    if (!jumps || !ready || wait) return
    const { delayMs, over, upMs, downMs, stretch } = M.arrive
    height.value = withDelay(
      delayMs,
      withSequence(
        withTiming(-over, { duration: upMs, easing: out }),
        withTiming(0, { duration: downMs, easing: into }, (done) => {
          'worklet'
          if (done) scheduleOnRN(haptic.tap)
        }),
      ),
    )
    squash.value = withDelay(
      delayMs,
      withSequence(
        withTiming(-stretch, { duration: upMs * 0.3 }),
        withTiming(0, { duration: upMs * 0.7 }),
        withTiming(-stretch / 2, { duration: downMs, easing: into }),
        withTiming(M.land.squash, { duration: M.land.inMs, easing: out }),
        withSpring(0, M.land.spring),
      ),
    )
    grounded.value = withDelay(delayMs + upMs, withTiming(1, { duration: downMs, easing: into }))
  }, [jumps, ready, wait, height, squash, grounded])

  const stand = useCallback(() => {
    height.value = 0
    grounded.value = 1
  }, [height, grounded])

  const hop = useCallback(() => {
    if (reduced || height.value > 0) return
    haptic.tap()
    const { crouch, crouchMs, over, upMs, downMs, stretch, leanDeg } = M.hop
    side.current = -side.current
    height.value = withDelay(crouchMs, withSequence(withTiming(-over, { duration: upMs, easing: out }), withTiming(0, { duration: downMs, easing: into })))
    squash.value = withSequence(
      withTiming(crouch, { duration: crouchMs, easing: out }),
      withTiming(-stretch, { duration: upMs * 0.4 }),
      withTiming(0, { duration: upMs * 0.6 }),
      withTiming(-stretch / 2, { duration: downMs, easing: into }),
      withTiming(M.land.squash * 0.7, { duration: M.land.inMs, easing: out }),
      withSpring(0, M.land.spring),
    )
    lean.value = withDelay(crouchMs, withSequence(withTiming(leanDeg * side.current, { duration: upMs, easing: out }), withSpring(0, M.hop.leanSpring)))
  }, [reduced, height, squash, lean])

  // Turned and squeezed about his feet: the caller sets the origin.
  const body = useAnimatedStyle(() => ({
    transform: [
      { translateY: height.value > 0 ? height.value * from : height.value * size },
      { rotate: `${lean.value}deg` },
      { scaleX: 1 + squash.value * 0.7 },
      { scaleY: 1 - squash.value },
    ],
  }))
  const shadow = useAnimatedStyle(() => {
    const air = Math.max(0, -height.value)
    return { opacity: grounded.value * Math.max(0, 1 - air * 2.4), transform: [{ scale: Math.max(0.4, 1 - air * 1.6) }] }
  })
  return { body, shadow, onLoad, hop, stand }
}
