import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { Check } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { usePlateTurn } from './setMotion'

interface Props {
  completed: boolean
  /** The set to do next: its ring is tinted. */
  next: boolean
  onPress: () => void
  label: string
  narrow: boolean
}

// The "complete set" check of a live set row. Ticking a set turns it over once, like a
// plate; pressing a done set, prop changes and reduced motion do not.
export function SetCheck({ completed, next, onPress, label, narrow }: Props) {
  const { accent, colors } = useTheme()
  const plate = usePlateTurn()
  const press = () => {
    if (!completed) plate.turn()
    onPress()
  }

  return (
    <Pressable
      onPress={press}
      className={`group/hit h-11 ${narrow ? 'w-11' : 'w-12'} items-center justify-center ${PRESS.control} ${interactive('rounded-xl', { inset: true })}`}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View style={plate.style}>
        <View
          className={`h-8 w-8 items-center justify-center rounded-full ${completed ? 'bg-primary' : 'border-2 group-hover/hit:bg-brand-500/20'}`}
          style={completed ? undefined : { borderColor: next ? accent : colors.txMuted }}
        >
          <Check size={16} color={completed ? '#ffffff' : next ? accent : colors.txMuted} strokeWidth={2.5} />
        </View>
      </Animated.View>
    </Pressable>
  )
}
