import { useEffect, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { useMotion } from '../../lib/useMotion'
import { MASCOT_PEEK as M } from '../../theme/lyftrMotion'
import type { MascotPose } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import { Mascot } from './Mascot'
import { IDLE } from './mood'
import type { MoveName } from './moves'
import { peekGone, readPeek, subscribePeek, type PeekKind } from './peek'

/** What he comes up for. No number goes with any of them: a weigh-in looks the same whatever it says. */
export const PEEKS: Record<PeekKind, { pose: MascotPose; move: MoveName }> = {
  weighIn: { pose: 'mascotScale', move: 'balance' },
  food: { pose: 'mascotBowl', move: 'chew' },
}

function Up({ kind, n: which, bottom }: { kind: PeekKind; n: number; bottom: number }) {
  const up = useSharedValue(0)
  useEffect(() => {
    up.value = withSequence(withSpring(1, M.spring), withDelay(M.stayMs, withTiming(0, { duration: M.outMs, easing: Easing.in(Easing.quad) })))
    const end = setTimeout(() => peekGone(which), M.inMs + M.stayMs + M.outMs)
    return () => clearTimeout(end)
  }, [which, up])
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, up.value * 3), transform: [{ translateY: (1 - up.value) * M.size }] }))
  const { pose, move } = PEEKS[kind]
  return (
    <View testID="mascot-peek" pointerEvents="none" {...HIDDEN} style={{ position: 'absolute', right: 8, bottom, width: M.size, height: M.size, overflow: 'hidden' }}>
      <Animated.View style={style}>
        <Mascot pose={pose} size={M.size} idle={IDLE.none} play={{ move, key: which }} />
      </Animated.View>
    </View>
  )
}

/** Stands once, over the tabs. He takes no touches and says nothing; with reduced motion he stays away. */
export function MascotPeek({ bottom }: { bottom: number }) {
  const asked = useSyncExternalStore(subscribePeek, readPeek, readPeek)
  const { reduced } = useMotion()
  return asked && !reduced ? <Up key={asked.n} kind={asked.kind} n={asked.n} bottom={bottom} /> : null
}
