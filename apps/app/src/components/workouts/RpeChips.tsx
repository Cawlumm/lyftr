import { useRef } from 'react'
import { Platform, Pressable, View, type PressableInstance } from 'react-native'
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
  const chips = useRef<(PressableInstance | null)[]>([])
  const web = Platform.OS === 'web'
  // A radio group is one Tab stop (the chosen chip, else the first); arrows move and choose (APG).
  const stop = Math.max(0, options.indexOf(set as number))
  const arrow = (i: number, e: { key: string; preventDefault: () => void }) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (i + step + options.length) % options.length
    chips.current[next]?.focus()
    onChange(options[next])
  }
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('workouts.set.rpe')} className="flex-row flex-wrap gap-2">
      {options.map((v, i) => {
        const on = v === set
        return (
          <Pressable
            key={v}
            ref={(r) => { chips.current[i] = r }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={t('workouts.set.rpeValue', { value: formatRpe(v) })}
            onPress={() => press(v)}
            {...webToggle(on, () => press(v))}
            {...((web ? { tabIndex: i === stop ? 0 : -1, onKeyDown: (e: { key: string; preventDefault: () => void }) => {
              if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); press(v) } else arrow(i, e)
            } } : {}) as object)}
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
