import { View } from 'react-native'
import { dayLabel, useTranslation, type ProgramDay, type weightShort } from '@lyftr/shared'
import type { ChangedDay } from '@lyftr/shared/src/pro/types'
import { AppText, Card } from '../ui'
import { linesOf } from './words'

/** One workout of the changed week: what is done, what it was, and why. */
export function DayPreview({ day, plan, unit, shorter }: { day: ChangedDay; plan: ProgramDay[]; unit: ReturnType<typeof weightShort> | ''; shorter: boolean }) {
  const { t } = useTranslation()
  const at = plan.findIndex((d) => d.id === day.id)
  const name = dayLabel(day, at < 0 ? day.order_index : at)
  return (
    <Card>
      <View accessible accessibilityRole="header" aria-level={3}>
        <AppText variant="subheading">{name}</AppText>
        {day.minutes != null && day.startable ? <AppText variant="caption" color="secondary">{t('fit.about', { count: day.minutes })}</AppText> : null}
      </View>
      {!day.startable ? <AppText variant="bodySemibold" className="mt-2">{t('fit.nothingDone')}</AppText>
        : !day.met ? <AppText variant="bodySemibold" className="mt-2">{t('fit.notMet')}</AppText> : null}
      {linesOf(day, plan, unit, t, shorter).map((line) => (
        <View key={line.key} accessible className="mt-3">
          {line.name ? <AppText variant="bodySemibold">{line.name}</AppText> : null}
          {line.what ? <AppText variant="body">{line.what}</AppText> : null}
          {line.was ? <AppText variant="caption" color="secondary">{t('fit.was', { what: line.was })}</AppText> : null}
          {line.why.map((why) => <AppText key={why} variant="caption" color="secondary">{why}</AppText>)}
        </View>
      ))}
    </Card>
  )
}
