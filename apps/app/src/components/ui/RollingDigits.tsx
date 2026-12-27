import { useEffect, useRef, useState } from 'react'
import { Animated, Platform, Text, View } from 'react-native'
import { useMotion } from '../../lib/useMotion'

const ROLL_MS = 170

// A number whose changed digit rolls: up into place when the value grew, down when it fell.
export function RollingDigits({ text, size, color, roll, direction }: {
  text: string
  size: number
  color: string
  /** Off while a button is held or the number is being typed: the end state at once. */
  roll: boolean
  direction: 1 | -1
}) {
  const { reduced } = useMotion()
  const chars = [...text]
  return (
    <View className="flex-row overflow-hidden">
      {chars.map((c, i) => (
        // Keyed from the right, so the ones stay the ones when a digit is gained at the front.
        <Cell key={chars.length - i} char={c} size={size} color={color} roll={roll && !reduced} direction={direction} />
      ))}
    </View>
  )
}

function Cell({ char, size, color, roll, direction }: { char: string; size: number; color: string; roll: boolean; direction: 1 | -1 }) {
  const at = useRef(new Animated.Value(1)).current
  const [seen, setSeen] = useState({ char, was: '' })
  if (seen.char !== char) setSeen({ char, was: roll ? seen.char : '' })
  useEffect(() => {
    if (!seen.was) { at.setValue(1); return }
    at.setValue(0)
    Animated.timing(at, { toValue: 1, duration: ROLL_MS, useNativeDriver: Platform.OS !== 'web' }).start()
  }, [seen, at])
  const style = { fontSize: size, lineHeight: size * 1.1, color, fontVariant: ['tabular-nums' as const] }
  const travel = size * 0.42 * direction
  return (
    <View>
      <Animated.View style={{
        opacity: at.interpolate({ inputRange: [0, 1], outputRange: [0.1, 1] }),
        transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }) }],
      }}>
        <Text maxFontSizeMultiplier={1.3} className="font-display" style={style}>{char}</Text>
      </Animated.View>
      {seen.was ? (
        <Animated.View style={{
          position: 'absolute', left: 0, right: 0, pointerEvents: 'none',
          opacity: at.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, -travel] }) }],
        }}>
          <Text maxFontSizeMultiplier={1.3} className="font-display" style={style}>{seen.was}</Text>
        </Animated.View>
      ) : null}
    </View>
  )
}
