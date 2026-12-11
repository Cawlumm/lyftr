import { Pressable } from 'react-native'
import type { LucideIcon } from './icons'
import { Icon } from './Icon'
import { AppText } from './Typography'
import { interactive, PRESS, TOUCH_MIN } from './interaction'
import { useTheme } from '../../theme/useTheme'

interface Props {
  label: string
  onPress: () => void
  icon?: LucideIcon
  /** `outline` is the suggested action, `neutral` the alternative beside it. */
  tone?: 'outline' | 'neutral'
  /** Read instead of the label when the label alone is not enough ("Other…" for what?). */
  accessibilityLabel?: string
}

// A pill-shaped action that sits inside a row of content (a suggestion to take, "Other…"). It is
// 44px tall by its own box; a long label shortens to one line rather than wrapping the pill.
export function ActionChip({ label, onPress, icon, tone = 'outline', accessibilityLabel }: Props) {
  const { accent } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={{ minHeight: TOUCH_MIN }}
      className={`max-w-full flex-row items-center gap-2 self-start rounded-full border px-4 ${PRESS.control} ${
        tone === 'outline' ? 'border-surface-border bg-transparent' : 'border-surface-border bg-surface-muted'
      } ${interactive('hover:bg-surface-muted')}`}
    >
      {icon ? <Icon icon={icon} size={16} color={tone === 'outline' ? accent : undefined} /> : null}
      <AppText variant="bodySemibold" color={tone === 'outline' ? 'primary' : 'secondary'} className="shrink" numberOfLines={1}>{label}</AppText>
    </Pressable>
  )
}
