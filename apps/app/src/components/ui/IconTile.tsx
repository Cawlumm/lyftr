import { View } from 'react-native'
import { semanticInk } from '@lyftr/shared'
import type { LucideIcon } from './icons'
import { Icon } from './Icon'
import { useTheme } from '../../theme/useTheme'

export type IconTileTone = 'brand' | 'success' | 'warning' | 'muted'

// Literal class strings so Tailwind sees them.
const TINT: Record<IconTileTone, string> = {
  brand: 'bg-brand-500/10',
  success: 'bg-success-500/15',
  warning: 'bg-warning-500/15',
  muted: 'bg-surface-muted',
}

// The tinted square behind an icon (a file, a count, a result). Decorative: the text beside it says it.
export function IconTile({ icon, tone = 'brand', size = 40 }: { icon: LucideIcon; tone?: IconTileTone; size?: number }) {
  const { accent, colors, mode } = useTheme()
  const ink = tone === 'brand' ? accent : tone === 'muted' ? colors.txSecondary : semanticInk[mode][tone]
  return (
    <View className={`items-center justify-center rounded-[10px] ${TINT[tone]}`} style={{ width: size, height: size }}>
      <Icon icon={icon} size={Math.round(size / 2)} color={ink} />
    </View>
  )
}
