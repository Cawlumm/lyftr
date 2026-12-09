import { View } from 'react-native'
import { countParams, formatDay, formatNumber, semanticInk, useTranslation, type ImportMonth, type ImportPreview, type Translate } from '@lyftr/shared'
import { AppText, Card, IconTile, MonthBars, StatRow } from '../ui'
import { FileText, Info } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'

const num = (n: number) => formatNumber(n, { grouped: true })

// "March 2024": the label's month names, from the first and last entry of the series.
// `inFile` names the workouts as the file's, for the result page, whose heading counts what was imported.
export function monthsLabel(months: readonly ImportMonth[], t: Translate, inFile = false): string {
  const total = months.reduce((n, m) => n + m.workouts, 0)
  return t(inFile ? 'settings.data.import.summary.monthsFile' : 'settings.data.import.summary.monthsAlt', {
    ...countParams(total),
    from: formatDay(`${months[0].month}-01`, 'monthYearLong'),
    to: formatDay(`${months[months.length - 1].month}-01`, 'monthYearLong'),
  })
}

// The hero of the review: the file, its three counts, the strip of workouts per month (when the
// server sent one and it spans more than a month) and what the import will do with it.
// `datesPending`: the date order is still to be chosen, so the range, the strip and the plan (all
// read from the dates) wait. `showPlan` false drops the line saying what will be imported.
export function ImportSummaryCard({ name, preview, count, datesPending = false, showPlan = true }: {
  name: string; preview: ImportPreview; count: number; datesPending?: boolean; showPlan?: boolean
}) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const months = preview.months ?? []
  const range = datesPending
    ? t('settings.data.import.summary.datePending')
    : preview.first_date
    ? t('settings.data.import.summary.range', { from: formatDay(preview.first_date, 'monthDayYear'), to: formatDay(preview.last_date, 'monthDayYear') })
    : null
  const dupes = preview.already_imported
  return (
    <Card className="gap-4">
      <View className="flex-row items-center gap-3">
        <IconTile icon={FileText} />
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold" numberOfLines={1}>{name}</AppText>
          {range ? <AppText variant="caption" color="secondary">{range}</AppText> : null}
        </View>
      </View>
      <StatRow
        items={[
          { value: num(preview.workouts), label: t('settings.data.import.summary.stats.workouts') },
          { value: num(preview.sets), label: t('settings.data.import.summary.stats.sets') },
          { value: num(preview.exercises?.length ?? 0), label: t('settings.data.import.summary.stats.exercises') },
        ]}
      />
      {!datesPending && months.length >= 2 ? (
        <View className="gap-2">
          <AppText variant="label" color="secondary" style={{ letterSpacing: 0.6 }}>{t('settings.data.import.summary.perMonth')}</AppText>
          <MonthBars months={months.map((m) => ({ month: m.month, amount: m.workouts }))} label={monthsLabel(months, t)} />
        </View>
      ) : null}
      {showPlan && !datesPending && (count > 0 || dupes > 0) ? (
        <>
          <View className="h-px bg-surface-border" />
          <View className="flex-row items-start gap-2">
            <View className="pt-0.5"><Info size={16} color={semanticInk[isDark ? 'dark' : 'light'].info} /></View>
            <AppText variant="caption" color="secondary" className="flex-1">
              {count > 0 ? <AppText variant="caption" className="font-sans-semibold">{t('settings.data.import.summary.willImport', countParams(count))} </AppText> : null}
              {dupes > 0 ? t('settings.data.import.summary.alreadyImported', countParams(dupes)) : null}
            </AppText>
          </View>
        </>
      ) : null}
    </Card>
  )
}
