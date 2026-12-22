import { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight } from './icons'
import type { LucideIcon } from './icons'
import { Icon as Glyph } from './Icon'
import { interactive, PRESS } from './interaction'
import { linkProps } from './link'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'

type Tint = 'brand' | 'danger' | 'muted'

interface Props {
  /** Leading tinted icon chip — the row's glyph (adds scannability to a long list). */
  icon?: LucideIcon
  /** Chip/icon color family. `destructive` forces danger regardless. */
  tint?: Tint
  label: string
  /** Muted sub-label under the title (wraps). */
  description?: string
  /** Right-aligned muted current value (e.g. an email or "lbs"). Ignored if `right` is set. */
  value?: string
  /** Right-aligned control node — a Toggle, a small button. Takes precedence over `value`. */
  right?: ReactNode
  /** Full-width control rendered under the row — a SegmentedControl or stepper (avoids the
   *  native right-slot collapse that clips flex-1 controls). */
  below?: ReactNode
  onPress?: () => void
  /** The page a drill-in row opens: a real link on web, the same button on native. */
  href?: string
  /** Said by a screen reader after the name, for a value drawn as pictures. */
  accessibilityValue?: string
  /** Drill-in affordance. */
  chevron?: boolean
  /** Red label + red icon for delete/reset-style actions. */
  destructive?: boolean
  /** Hairline top border — set on every row but the first to divide a group. */
  divider?: boolean
}

const CHIP: Record<Tint, string> = {
  brand: 'bg-brand-500/10',
  danger: 'bg-error-500/10',
  muted: 'bg-surface-muted',
}

// The settings list-row primitive: a tinted icon chip, a label (+ optional description),
// and either a right-aligned value/control or a full-width control below. Mirrors the
// iOS/Linear row (label left · control right · chevron for drill-ins); rows are ≥52px for a
// comfortable tap target and press with a subtle fade when interactive.
export function SettingsRow({
  icon: Icon,
  tint = 'brand',
  label,
  description,
  value,
  right,
  below,
  onPress,
  href,
  chevron,
  accessibilityValue,
  destructive,
  divider,
}: Props) {
  const { colors, accent, brand, isDark } = useTheme()
  const isDanger = destructive || tint === 'danger'
  // errorSoft reads on dark, error on light — same split the IconButton/ConfirmSheet use.
  const iconColor = isDanger ? (isDark ? brand.errorSoft : brand.error) : tint === 'muted' ? colors.txMuted : accent
  const chip = isDanger ? CHIP.danger : CHIP[tint]
  // A row with an href is a link on web; linkProps keeps it the same button on native.
  const press = href && onPress ? linkProps(href, onPress) : { onPress }

  const line = (
    <View className="flex-row items-center py-3" style={{ minHeight: 52 }}>
      {Icon ? (
        <View className={`mr-3 h-7 w-7 items-center justify-center rounded-lg ${chip}`}>
          <Glyph icon={Icon} size="md" color={iconColor} />
        </View>
      ) : null}
      <View className="min-w-[40%] flex-1 pr-3">
        <AppText variant="bodySemibold" color={destructive ? 'error' : undefined}>
          {label}
        </AppText>
        {description ? (
          <AppText variant="caption" color="muted" className="mt-0.5">
            {description}
          </AppText>
        ) : null}
      </View>
      {right ? right : value ? (
        <AppText variant="body" color="muted" numberOfLines={1} className="max-w-[56%] shrink">
          {value}
        </AppText>
      ) : null}
      {chevron ? <Glyph icon={ChevronRight} size={18} color={colors.txMuted} strokeWidth={2} style={{ marginLeft: 4 }} /> : null}
    </View>
  )

  return (
    <View className={divider ? 'border-t border-surface-border' : ''}>
      {onPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityValue ? `${label}, ${accessibilityValue}` : undefined} {...press} className={`rounded-lg ${PRESS.row} ${interactive('hover:bg-surface-muted', { inset: true })}`}>
          {line}
        </Pressable>
      ) : (
        line
      )}
      {below ? <View className="pb-3">{below}</View> : null}
    </View>
  )
}
