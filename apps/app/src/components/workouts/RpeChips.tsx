import { Pressable, View } from 'react-native'
import { RPE_CHOICES, formatRpe, useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { TOUCH_MIN, interactive, webToggle } from '../ui/interaction'

interface Props {
  /** 0 or undefined is unset. */
  value: number | undefined
  onChange: (rpe: number | undefined) => void
}

// RPE as a row of wrapping chips, 6 to 10 in half steps (a radio group). Tapping the chosen
// chip clears it. A stored value off the scale (an import) shows as one extra chosen chip in
// front, so it is never hidden; picking another replaces it.
export function RpeChips({ value, onChange }: Props) {
  const { t } = useTranslation()
  const set = value || undefined
  const options = set != null && !RPE_CHOICES.includes(set) ? [set, ...RPE_CHOICES] : RPE_CHOICES
  const press = (v: number) => onChange(v === set ? undefined : v)
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('workouts.set.rpe')} className="flex-row flex-wrap gap-2">
      {options.map((v) => {
        const on = v === set
        return (
          <Pressable
            key={v}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={t('workouts.set.rpeValue', { value: formatRpe(v) })}
            onPress={() => press(v)}
            {...webToggle(on, () => press(v))}
            style={{ minWidth: TOUCH_MIN, minHeight: TOUCH_MIN }}
            className={`items-center justify-center rounded-xl px-2 active:opacity-70 ${
              on ? 'border-2 border-brand-500 bg-brand-500/25' : 'border border-surface-border bg-surface-muted'
            } ${interactive('hover:bg-surface-border')}`}
          >
            <AppText variant={on ? 'bodySemibold' : 'body'} style={{ fontVariant: ['tabular-nums'] }}>{formatRpe(v)}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
