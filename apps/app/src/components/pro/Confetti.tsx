// Confetti that falls once and stays where it lands. With reduced motion it is simply there.
import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { HIDDEN } from '../ui/hidden'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { CONFETTI } from './colors'

const COUNT = 36
// Scattered, and the same every time: shares of the space across and down, size and turn.
const PIECES = Array.from({ length: COUNT }, (_, i) => ({
  x: ((i * 89 + i * i * 13) % 101) / 100,
  y: ((i * 53 + i * i * 31) % 97) / 100,
  w: 7 + (i % 3) * 3,
  h: 12 + (i % 4) * 3,
  turn: i * 47,
  color: CONFETTI[i % CONFETTI.length],
}))

function Piece({ piece, fall, drop }: { piece: (typeof PIECES)[number]; fall: SharedValue<number>; drop: number }) {
  const moving = useAnimatedStyle(() => ({
    transform: [
      { translateY: (fall.value - 1) * (piece.y * drop + drop / 3) },
      { rotate: `${piece.turn + (1 - fall.value) * 220}deg` },
    ],
  }))
  return (
    <Animated.View
      style={[{ position: 'absolute', left: `${piece.x * 97}%`, top: `${piece.y * 96}%`, width: piece.w, height: piece.h, borderRadius: 3, backgroundColor: piece.color }, moving]}
    />
  )
}

/** `above`: how far over its place it reaches, to the top of the screen. `drop`: how far a piece falls. */
export function Confetti({ above, drop }: { above: number; drop: number }) {
  const { reduced } = useMotion()
  const fall = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    fall.value = reduced ? 1 : withTiming(1, { duration: PRO_MOTION.confettiMs, easing: Easing.out(Easing.quad) })
  }, [reduced, fall])
  return (
    <View testID="confetti" {...HIDDEN} pointerEvents="none" style={{ position: 'absolute', top: -above, bottom: 0, left: -20, right: -20, overflow: 'hidden' }}>
      {PIECES.map((piece, i) => <Piece key={i} piece={piece} fall={fall} drop={drop} />)}
    </View>
  )
}
