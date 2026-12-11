import { View } from 'react-native'
import type { LucideIcon } from './icons'
import { IconTile, type IconTileTone } from './IconTile'
import { AppText } from './Typography'

// One count with an icon and its label, in a bordered tile; a row of up to three shares the width.
export function StatTile({ icon, tone, value, label }: { icon: LucideIcon; tone?: IconTileTone; value: string; label: string }) {
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} className="min-w-0 flex-1 gap-2 rounded-2xl border border-surface-border bg-surface-raised p-3">
      <IconTile icon={icon} tone={tone} />
      <View>
        <AppText variant="numeric" className="text-[26px] leading-[30px]" numberOfLines={1}>{value}</AppText>
        <AppText variant="caption" color="secondary">{label}</AppText>
      </View>
    </View>
  )
}
