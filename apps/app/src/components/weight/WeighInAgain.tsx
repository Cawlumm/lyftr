import { View } from 'react-native'
import { formatDate, formatNumber, displayWeight, entryDay, todayStr, useTranslation, weightShort, type WeightLog } from '@lyftr/shared'
import { Alert, AppText, SheetButton, SheetHead } from '../ui'
import { weighInTime } from '../../lib/weighIn'

// The second weigh-in of a day. The server holds one a day, so it takes the first one's place or is
// left. With `first` null the day could not be checked, and saving it may still take another's place.
export function WeighInAgain({ titleId, first, unit, busy, error, onReplace, onKeep }: {
  titleId: string
  first: WeightLog | null
  unit: string
  busy: boolean
  error?: string
  onReplace: () => void
  onKeep: () => void
}) {
  const { t } = useTranslation()
  const at = first ? weighInTime(first.logged_at) : null
  const today = !!first && entryDay(first) === todayStr()
  const figures = first ? { weight: formatNumber(displayWeight(first.weight, unit), { fixed: true }), unit: weightShort(unit), time: at ? formatDate(at, 'time') : '' } : {}
  return (
    <View>
      <SheetHead title={t(!first ? 'weight.page.uncheckedTitle' : today ? 'weight.page.alreadyTitle' : 'weight.page.alreadyDayTitle')} titleId={titleId} />
      <View className="gap-1 px-[22px]">
        <AppText variant="body" color="secondary" className="mb-3">
          {t(!first ? 'weight.page.uncheckedBody' : at ? 'weight.page.alreadyBody' : today ? 'weight.page.alreadyBodyToday' : 'weight.page.alreadyDayBody', figures)}
        </AppText>
        {error ? <Alert variant="error" size="compact" className="mb-3">{error}</Alert> : null}
        <SheetButton label={t(first ? 'weight.page.useNew' : 'weight.page.saveAnyway')} variant="primary" disabled={busy} onPress={onReplace} />
        <SheetButton label={t(first ? 'weight.page.keepFirst' : 'common.cancel')} variant="muted" disabled={busy} onPress={onKeep} />
      </View>
    </View>
  )
}
