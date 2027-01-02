import { Platform, Pressable, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useTranslation } from '@lyftr/shared'
import { ProMark } from '../pro/ProMark'
import { COMPACT_MAX_FONT_SCALE, TOUCH_MIN, touchTarget } from './interaction'

interface Option<T extends string> {
  value: T
  label: string
  /** Opened by Pro and not had: carries its mark, and a press asks `onPro` instead of picking it. */
  pro?: boolean
}

interface Props<T extends string> {
  options: readonly Option<T>[] | Option<T>[]
  value: T
  onChange: (v: T) => void
  onPro?: () => void
  size?: 'sm' | 'md'
  className?: string
  /** Shown but not pressable (a control that waits on another choice); each segment says so. */
  disabled?: boolean
}

// `height` is the drawn pill's, which the tap area is padded out from, up and down only: the
// segments touch, so padding sideways would lay one's tap area over its neighbour's. For the same
// reason the row has no gap or side padding of its own, which leaves each segment all the width
// there is (three in 132px come to 44), and its border is drawn over nothing.
const ITEM: Record<'sm' | 'md', { item: string; text: string; height: number }> = {
  sm: { item: 'min-h-9 py-1.5', text: 'text-[14px]', height: 36 },
  md: { item: 'min-h-11 py-2', text: 'text-[15px]', height: TOUCH_MIN },
}

// One of two to four: a pill, the picked segment filled like the main button. Generic over the value type so `onChange` stays
// narrow at call sites.
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  onPro,
  size = 'md',
  className = '',
  disabled = false,
}: Props<T>) {
  const { t } = useTranslation()
  const s = ITEM[size]
  const hit = touchTarget(TOUCH_MIN, s.height)
  return (
    <View className={`flex-row py-0.5 ${className}`} style={disabled ? { opacity: 0.5 } : undefined}>
      <View pointerEvents="none" className="absolute inset-0 rounded-full border border-surface-border bg-surface-raised/70" />
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled }}
            {...(opt.pro && { accessibilityLabel: `${opt.label}, ${t('pro.tablePro')}` })}
            disabled={disabled}
            // react-native-web does not turn accessibilityState into DOM attributes, and
            // aria-selected is not valid on a button, so the chosen segment is a pressed toggle.
            {...(Platform.OS === 'web' ? { 'aria-pressed': active } : {})}
            onPress={() => {
              if (active) return
              // Segment switches are exactly what iOS uses selection haptics for;
              // no-ops (web) are swallowed rather than crashing the tap.
              Haptics.selectionAsync().catch(() => {})
              if (opt.pro) onPro?.()
              else onChange(opt.value)
            }}
            style={hit.style}
            className={`flex-1 ${active ? '' : 'active:opacity-70'} ${hit.outer}`}
          >
            <View className={`mx-0.5 flex-row items-center justify-center ${size === 'sm' ? 'gap-0.5' : 'gap-1'} rounded-full px-0.5 group-hover/hit:bg-surface-muted ${s.item} ${hit.inner}`}>
              {/* The pick is a fill of its own that is only shown or not: Android can draw square corners on
                  a view whose background arrives after its radius. */}
              <View testID="segment-fill" className="absolute inset-0 rounded-full bg-cta" style={{ opacity: active ? 1 : 0 }} />
              <Text
                // "12 weeks" stays on one line: the letters give way first.
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE}
                className={`shrink text-center ${s.text} ${active ? 'font-sans-bold text-cta-ink' : 'font-sans-semibold text-tx-secondary'}`}
              >
                {opt.label}
              </Text>
              {opt.pro ? <ProMark tight={size === 'sm'} /> : null}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}
