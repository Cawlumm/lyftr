import { Image, Platform, Pressable, View } from 'react-native'
import { AppText, interactive } from '../ui'
import { webToggle } from '../ui/interaction'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { OBJECT_FOR } from '../workouts/HowTo'

// Equipment as felt objects, three to a row: the filter's choice and the form's.
export function ObjectTiles({ options, value, onPick, radio, label }: {
  options: readonly { value: string; label: string }[]
  value: string | null | undefined
  onPick: (value: string) => void
  /** One is always chosen; without it a tap on the chosen one lets it go. */
  radio?: boolean
  label: string
}) {
  return (
    <View role={radio ? 'radiogroup' : 'group'} aria-label={label} className="flex-row flex-wrap gap-2">
      {options.map((o) => {
        const on = value === o.value
        return (
          <Pressable
            key={o.value}
            accessibilityRole={radio ? 'radio' : 'button'}
            accessibilityState={radio ? { checked: on } : { selected: on }}
            accessibilityLabel={o.label}
            {...(radio ? webToggle(on, () => onPick(o.value)) : Platform.OS === 'web' ? { 'aria-pressed': on } : {})}
            onPress={() => onPick(o.value)}
            style={{ flexBasis: '30%', flexGrow: 1 }}
            className={`items-center rounded-2xl bg-surface-raised px-1 py-2 active:opacity-70 ${on ? 'border-2 border-cta' : 'border border-surface-border'} ${interactive('hover:bg-surface-muted')}`}
          >
            <Image source={OBJECT_IMAGES[OBJECT_FOR[o.value] ?? 'gym-bag']} resizeMode="contain" style={{ width: 46, height: 46 }} />
            <AppText variant="caption" className="text-center">{o.label}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
