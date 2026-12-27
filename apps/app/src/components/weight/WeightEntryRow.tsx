import { Pressable, View } from 'react-native'
import { displayWeight, entryDay, formatDay, formatNumber, weightShort, type WeightLog, useTranslation } from '@lyftr/shared'
import { AppText, UploadStatusIcon, type UploadStatus } from '../ui'
import { PRESS, interactive } from '../ui/interaction'
import { weighInDay } from '../../lib/weighIn'

interface Props {
  item: WeightLog
  unit: 'lbs' | 'kg' | ''
  onPress: () => void
  /** A weigh-in that is only on this phone: the same row with a status icon beside its figure. */
  status?: UploadStatus
}

// One weigh-in: its day and note, its weight. A press opens it.
export function WeightEntryRow({ item, unit, onPress, status }: Props) {
  const { t } = useTranslation()
  const wUnit = weightShort(unit)
  const weight = formatNumber(displayWeight(item.weight, unit), { fixed: true })
  const label = t('weight.row.link', { weight, unit: wUnit, date: formatDay(entryDay(item), 'monthDayYear') })
  return (
    <Pressable
      testID="weight-row"
      accessibilityRole="button"
      accessibilityLabel={status ? `${label}, ${status.label}` : label}
      onPress={status?.onPress ?? onPress}
      className={`min-h-[58px] flex-row items-center gap-3 border-b border-surface-border py-2 ${PRESS.row} ${interactive('hover:opacity-80', { inset: true })}`}
    >
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold">{weighInDay(entryDay(item))}</AppText>
        {item.notes ? <AppText variant="caption" numberOfLines={1}>{item.notes}</AppText> : null}
      </View>
      {status ? <UploadStatusIcon kind={status.kind} testIdPrefix="weight" /> : null}
      <AppText variant="heading" role={undefined} className="text-[18px]" style={{ fontVariant: ['tabular-nums'] }}>
        {weight}
        <AppText variant="caption">{` ${wUnit}`}</AppText>
      </AppText>
    </Pressable>
  )
}
