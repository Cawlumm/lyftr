import { Pressable, Text, View } from 'react-native'
import type { LucideIcon } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { useTheme } from '../../../theme/useTheme'
import { PLATE } from '../../ui/objects/hues'

export interface Act {
  id: string
  label: string
  /** When the words on screen are shortened. */
  say?: string
  icon: LucideIcon
  disabled?: boolean
  selected?: boolean
  /** Opens and closes something: whether it is open, drawn in the text's own ink when it is. */
  expanded?: boolean
  onPress: () => void
}

/** What people do between sets. At large text it becomes two rows of two. */
export function ActionRow({ acts, wrap }: { acts: Act[]; wrap: boolean }) {
  const { isDark, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  return (
    <View testID="gym-action-row" className={`min-h-[46px] flex-row items-center justify-between ${wrap ? 'flex-wrap' : ''}`}>
      {acts.map(({ id, label, say, icon: Icon, disabled, selected, expanded, onPress }) => (
        <Pressable
          key={id}
          testID={`gym-act-${id}`}
          onPress={onPress}
          disabled={disabled}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={say ?? label}
          accessibilityState={{ disabled: !!disabled, ...(selected != null && { selected }), ...(expanded != null && { expanded }) }}
          {...(expanded != null ? { 'aria-expanded': expanded } : {})}
          className={`min-h-11 min-w-11 flex-row items-center justify-center gap-1 rounded-xl active:opacity-60 ${wrap ? 'w-1/2' : ''} ${disabled ? 'opacity-40' : ''} ${interactive('hover:opacity-70', { disabled })}`}
        >
          <Icon size={17} color={selected ? accent : expanded ? ink.text : ink.quiet} />
          <Text numberOfLines={1} maxFontSizeMultiplier={2} className={`text-sm ${expanded ? 'font-sans-bold' : 'font-sans-semibold'}`} style={{ color: selected ? accent : expanded ? ink.text : ink.quiet }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}
