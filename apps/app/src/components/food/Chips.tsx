import { Pressable, ScrollView } from 'react-native'
import { AppText, interactive } from '../ui'
import { haptic } from '../../lib/haptics'

// One of several, in a row that scrolls sideways when the words are long.
export function Chips<T extends string>({ options, value, onChange }: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0" contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            aria-pressed={on}
            onPress={() => { haptic.select(); onChange(o.value) }}
            className={`min-h-11 justify-center rounded-full px-4 ${on ? 'bg-cta' : 'border border-surface-border bg-surface-raised'} ${interactive('hover:opacity-80')}`}
          >
            <AppText variant="bodySemibold" color={on ? 'inverse' : 'primary'}>{o.label}</AppText>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
