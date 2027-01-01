// What Pro adds, a line for each part, with what of it is free.
import { View } from 'react-native'
import { useTranslation, type FreeLimits } from '@lyftr/shared'
import { AppText } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { Icon } from '../ui/Icon'
import { CalendarCheck, ChartLine, Infinity as NoEnd, PersonStanding, Target, TrendingUp, type LucideIcon } from '../ui/icons'
import { INK, TILE } from './colors'
import { freeOf, type Part } from './parts'

const ICONS: Record<Part, LucideIcon> = { week: CalendarCheck, weights: TrendingUp, charts: ChartLine, muscles: PersonStanding, goals: Target, more: NoEnd }

export function PartList({ parts, sent }: { parts: readonly Part[]; sent: FreeLimits }) {
  const { t } = useTranslation()
  return (
    <View className="gap-3">
      {parts.map((part) => (
        <View key={part} testID={`pro-part-${part}`} accessible className="flex-row items-center gap-3">
          <View {...HIDDEN} className="h-10 w-10 items-center justify-center rounded-[13px]" style={{ backgroundColor: TILE }}>
            <Icon icon={ICONS[part]} size={21} color={INK} strokeWidth={2.2} />
          </View>
          <View className="min-w-0 flex-1">
            <AppText variant="bodySemibold">{t(`pro.says.${part}`)}</AppText>
            <AppText variant="caption" color="secondary">{freeOf(t, part, sent)}</AppText>
          </View>
        </View>
      ))}
    </View>
  )
}
