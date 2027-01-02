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
  onPress: () => void
}

/** What can be done to a set already done, while it is on the plate. At large text two rows of two. */
export function ActionRow({ acts, wrap, plain }: { acts: Act[]; wrap: boolean; plain?: boolean }) {
  const { isDark, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  return (
    <View testID="gym-action-row" className={`min-h-[46px] flex-row flex-wrap items-center justify-between ${wrap ? '' : 'gap-x-3'}`}>
      {acts.map(({ id, label, say, icon: Icon, disabled, selected, onPress }) => (
        <Pressable
          key={id}
          testID={`gym-act-${id}`}
          onPress={onPress}
          disabled={disabled}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={say ?? label}
          accessibilityState={{ disabled: !!disabled, ...(selected != null && { selected }) }}
          className={`min-h-11 min-w-11 flex-row items-center justify-center gap-1 rounded-xl active:opacity-60 ${wrap ? 'w-1/2' : ''} ${disabled ? 'opacity-40' : ''} ${interactive('hover:opacity-70', { disabled })}`}
        >
          {/* Words alone on a narrow phone: with pictures the four ran into each other. */}
          {plain ? null : <Icon size={17} color={selected ? accent : ink.quiet} />}
          <Text numberOfLines={1} maxFontSizeMultiplier={2} className="font-sans-semibold text-sm" style={{ color: selected ? accent : ink.quiet }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}
