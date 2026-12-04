import { Pressable, View } from 'react-native'
import { AppText, COMPACT_MAX_FONT_SCALE } from '../../ui'
import { interactive, TOUCH_MIN, webToggle } from '../../ui/interaction'

export interface MetricChip<T extends string> {
  value: T
  label: string
}

// A size class would race the variant's own text-[15px] (stylesheet order decides), so the size is a
// style; the line height leaves room for a second line's descenders.
const CHIP_TEXT = { fontSize: 14, lineHeight: 18 }

// One radio row of equal-width chips (IconTileGroup's chip layout wraps and orphans a chip). A
// label may take two lines inside its chip; the chips never leave the row.
export function MetricChips<T extends string>({ label, options, value, onChange }: {
  label: string
  options: readonly MetricChip<T>[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row gap-2">
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            {...webToggle(on, () => onChange(o.value))}
            style={{ minHeight: TOUCH_MIN }}
            className={`min-w-0 flex-1 items-center justify-center rounded-2xl border px-1 py-1.5 active:opacity-70 ${
              on ? 'border-brand-500 bg-brand-500/15' : 'border-surface-border bg-surface-muted'
            } ${interactive('hover:bg-surface-border')}`}
          >
            <AppText variant="bodySemibold" color={on ? 'primary' : 'secondary'} numberOfLines={2} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} adjustsFontSizeToFit minimumFontScale={0.85} className="text-center" style={CHIP_TEXT}>{o.label}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
