import { Pressable } from 'react-native'
import { AppText, interactive, TOUCH_MIN, type linkProps } from '../ui'
import { useTheme } from '../../theme/useTheme'

// The design's quiet teal link at the end of a line: a smaller act than a button.
export function TextLink({ title, label, onPress, link }: {
  title: string
  /** The spoken name, where it says more than the word; it starts with the word. */
  label?: string
  onPress?: () => void
  link?: ReturnType<typeof linkProps>
}) {
  const { accent } = useTheme()
  return (
    <Pressable
      {...(link ?? asButton(onPress))}
      accessibilityLabel={label}
      style={{ minHeight: TOUCH_MIN, minWidth: TOUCH_MIN }}
      className={`items-end justify-center pl-2 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
    >
      <AppText variant="bodySemibold" style={{ color: accent }}>{title}</AppText>
    </Pressable>
  )
}

const asButton = (onPress?: () => void) => ({ onPress, accessibilityRole: 'button' as const })
