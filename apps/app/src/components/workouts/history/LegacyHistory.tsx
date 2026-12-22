import { useEffect, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { subDays } from 'date-fns'
import { displayWeight, shownWeight, formatDate, weightShort, useTranslation, type ExerciseHistoryPoint, type PersonalRecord } from '@lyftr/shared'
import { AppText, SegmentedControl } from '../../ui'
import { Trophy } from '../../ui/icons'
import { ExerciseHistoryChart, type ChartPoint } from '../ExerciseHistoryChart'
import { client } from '../../../lib/lyftr'
import { useTheme } from '../../../theme/useTheme'

const HISTORY_PERIODS = ['1m', '3m', '6m', 'All'] as const
type HistoryPeriod = typeof HISTORY_PERIODS[number]
const HISTORY_DAYS: Record<HistoryPeriod, number | null> = { '1m': 30, '3m': 90, '6m': 180, 'All': null }

// The personal-best card and the weight-progression chart a server without the history endpoints
// can still fill (GET /prs and /history). Kept as it was before exercise history v2.
export function LegacyHistory({ exerciseId, unit }: { exerciseId: number; unit: string }) {
  const { t } = useTranslation()
  const { brand } = useTheme()
  const wUnit = weightShort(unit)
  const [pr, setPR] = useState<PersonalRecord | null>(null)
  const [history, setHistory] = useState<ExerciseHistoryPoint[]>([])
  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>('3m')
  const [chartWidth, setChartWidth] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      client.exerciseAPI.getPRs(exerciseId).catch(() => null),
      client.exerciseAPI.getHistory(exerciseId, 50).catch(() => []),
    ]).then(([prData, histData]) => {
      if (cancelled) return
      setPR(prData)
      setHistory(histData || [])
    })
    return () => { cancelled = true }
  }, [exerciseId])

  const filteredHistory = useMemo(() => {
    const days = HISTORY_DAYS[historyPeriod]
    if (days == null) return history
    const cutoff = subDays(new Date(), days).getTime()
    return history.filter((h) => new Date(h.date).getTime() >= cutoff)
  }, [history, historyPeriod])

  const periodOptions = HISTORY_PERIODS.map((p) => ({ value: p, label: t(`exercises.detail.period.${p}`) }))
  const chartData: ChartPoint[] = [...filteredHistory].reverse().map((h) => ({
    date: formatDate(new Date(h.date), 'numericMonthDay'),
    weight: displayWeight(h.max_weight, wUnit),
  }))

  // Personal record — gold "achievement" treatment: tinted card + trophy chip, a hero weight,
  // and a divided Est. 1RM footer.
  const prCard = pr && pr.weight > 0 ? (
    <View className="rounded-2xl border border-warning-500/25 bg-warning-500/[0.06] p-4">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <View className="h-7 w-7 items-center justify-center rounded-full bg-warning-500/15">
            <Trophy size={15} color={brand.warningSoft} />
          </View>
          <AppText variant="label" color="muted" className="uppercase">{t('exercises.detail.personalBest')}</AppText>
        </View>
        <AppText variant="caption" color="muted">{formatDate(new Date(pr.date), 'monthDayYear')}</AppText>
      </View>

      <View className="mt-3 flex-row items-end gap-2">
        <Text className="font-display text-3xl text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>
          {shownWeight(pr.weight, wUnit)}
        </Text>
        <AppText variant="body" color="muted" className="mb-1">{t('exercises.detail.bestSet', { unit: wUnit, count: pr.reps })}</AppText>
      </View>

      <View className="mt-3 flex-row items-center justify-between border-t border-warning-500/15 pt-3">
        <AppText variant="caption" color="muted">{t('exercises.detail.estimated1rm')}</AppText>
        <AppText variant="bodySemibold" style={{ fontVariant: ['tabular-nums'] }}>
          {shownWeight(pr.estimated_1rm, wUnit)} {wUnit}
        </AppText>
      </View>
    </View>
  ) : null
  const historyCard = history.length >= 2 ? (
    <View className="rounded-2xl border border-surface-border bg-surface-raised p-4">
      {/* Label + period selector STACKED: the 4-option control + label don't fit
          on one row at real device widths (overflowed/clipped the card). */}
      <AppText variant="label" color="muted" className="mb-3 uppercase">{t('exercises.detail.weightProgression')}</AppText>
      <SegmentedControl size="sm" className="mb-3" options={periodOptions} value={historyPeriod} onChange={setHistoryPeriod} />
      <View onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
        {chartData.length < 2 ? (
          <View className="h-[110px] items-center justify-center">
            <AppText variant="body" color="muted">{t('exercises.detail.noPeriodData')}</AppText>
          </View>
        ) : (
          <ExerciseHistoryChart data={chartData} width={chartWidth} unit={wUnit} />
        )}
      </View>
    </View>
  ) : null
  if (!prCard && !historyCard) return null
  return <View className="gap-5">{prCard}{historyCard}</View>
}
