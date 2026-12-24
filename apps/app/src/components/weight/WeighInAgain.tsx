import { View } from 'react-native'
import { formatDate, formatNumber, displayWeight, useTranslation, weightShort, type WeightLog } from '@lyftr/shared'
import { Alert, AppText, SheetButton, SheetHead } from '../ui'
import { weighInTime } from '../../lib/weighIn'

// The second weigh-in of a day. The server holds one a day, so it takes the first one's place or is left.
export function WeighInAgain({ titleId, first, unit, busy, error, onReplace, onKeep }: {
  titleId: string
  first: WeightLog
  unit: string
  busy: boolean
  error?: string
  onReplace: () => void
  onKeep: () => void
}) {
  const { t } = useTranslation()
  const at = weighInTime(first.logged_at)
  return (
    <View>
      <SheetHead title={t('weight.page.alreadyTitle')} titleId={titleId} />
      <View className="gap-1 px-[22px]">
        <AppText variant="body" color="secondary" className="mb-3">
          {t(at ? 'weight.page.alreadyBody' : 'weight.page.alreadyBodyToday', {
            weight: formatNumber(displayWeight(first.weight, unit), { fixed: true }),
            unit: weightShort(unit),
            time: at ? formatDate(at, 'time') : '',
          })}
        </AppText>
        {error ? <Alert variant="error" size="compact" className="mb-3">{error}</Alert> : null}
        <SheetButton label={t('weight.page.useNew')} variant="primary" disabled={busy} onPress={onReplace} />
        <SheetButton label={t('weight.page.keepFirst')} variant="muted" disabled={busy} onPress={onKeep} />
      </View>
    </View>
  )
}
