import { useWindowDimensions, View } from 'react-native'
import { type LucideIcon } from './icons'
import { AppText } from './Typography'
import { COMPACT_MAX_FONT_SCALE } from './interaction'
import { useTheme } from '../../theme/useTheme'

export type HistoryTileTone = 'gold' | 'brand' | 'neutral'

interface Props {
  icon: LucideIcon
  label: string
  /** Already formatted for the reader. */
  value: string
  tone?: HistoryTileTone
}

// An icon chip, a small label and one big figure. Three fit a 320px row: the label may take two
// lines there (all three keep the same height), the value stays on one (it shrinks rather than wrapping).
export function HistoryStatTile({ icon: Glyph, label, value, tone = 'neutral' }: Props) {
  const { colors, accent, brand } = useTheme()
  // adjustsFontSizeToFit does not shrink on web, so a 320px row gets a smaller figure outright.
  const narrow = useWindowDimensions().width < 360
  const gold = tone === 'gold'
  const ink = gold ? brand.warningSoft : tone === 'brand' ? accent : colors.txMuted
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      className={`min-w-0 flex-1 gap-1.5 rounded-2xl border p-3 ${gold ? 'border-warning-500/30 bg-warning-500/[0.08]' : 'border-surface-border bg-surface-raised'}`}
    >
      <View className={`h-8 w-8 items-center justify-center rounded-[10px] ${gold ? 'bg-warning-500/15' : tone === 'brand' ? 'bg-brand-500/15' : 'bg-surface-muted'}`}>
        <Glyph size={18} color={ink} strokeWidth={2.2} />
      </View>
      <AppText variant="caption" color="secondary" numberOfLines={2} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className={`font-sans-semibold ${narrow ? 'min-h-[32px]' : ''}`}>{label}</AppText>
      <AppText variant="display" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontSize: narrow ? 15 : 20, lineHeight: 26, fontVariant: ['tabular-nums'] }}>{value}</AppText>
    </View>
  )
}
