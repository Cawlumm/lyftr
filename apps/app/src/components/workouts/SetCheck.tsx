import { Pressable } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import { CheckCircle2 } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { DURATION, EASING } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'

interface Props {
  completed: boolean
  /** The set to do next: its check is tinted. */
  next: boolean
  onPress: () => void
  label: string
  narrow: boolean
}

// The "complete set" check of a live set row. Ticking a set bumps the icon 1 -> 1.15 -> 1 over
// DURATION.base; pressing a done set, prop changes and reduced motion do not.
export function SetCheck({ completed, next, onPress, label, narrow }: Props) {
  const { accent, colors } = useTheme()
  const motion = useMotion()
  const scale = useSharedValue(1)

  // Driven by the person's own tap, never by the prop: rows are keyed by index, so deleting or
  // reordering a set makes a neighbour's `completed` flip without anyone ticking it.
  const press = () => {
    if (!completed && !motion.reduced) {
      const half = DURATION.base / 2
      scale.value = withSequence(
        withTiming(1.15, { duration: half, easing: EASING.enter }),
        withTiming(1, { duration: half, easing: EASING.enter }),
      )
    }
    onPress()
  }

  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))

  return (
    <Pressable
      onPress={press}
      className={`h-11 ${narrow ? 'w-11' : 'w-12'} items-center justify-center ${completed ? 'bg-primary' : next ? 'bg-brand-500/20' : ''} ${PRESS.control} ${interactive(completed ? 'hover:bg-primary-hover' : 'hover:bg-brand-500/30', { inset: true })}`}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View style={iconStyle}>
        <CheckCircle2 size={24} color={completed ? '#ffffff' : next ? accent : colors.txMuted} />
      </Animated.View>
    </Pressable>
  )
}
