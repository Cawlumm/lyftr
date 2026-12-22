import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { AppText, Card, ErrorState, Label, PageHeader, Screen, scrollBleed, SectionHeader, SegmentedControl, StatFailure } from '../ui'
import { CalendarDays } from '../ui/icons'
import { MacroHistoryChart, type MacroHistoryPoint } from '../nutrition/NutritionCharts'
import { MACRO_COLORS } from '../nutrition/nutritionMeta'
import { useTabBarInset } from '../shell/barLayout'
import { client } from '../../lib/lyftr'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useTheme } from '../../theme/useTheme'

const HISTORY_PERIODS = ['7d', '30d', '90d'] as const
type HistoryPeriod = typeof HISTORY_PERIODS[number]
const HISTORY_OPTIONS = HISTORY_PERIODS.map((p) => ({ value: p, label: p }))

// Food over time.
export function Trends() {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { width: windowWidth } = useWindowDimensions()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const [historyError, setHistoryError] = useState<UiMessage | null>(null)
  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>('30d')
  const [historyData, setHistoryData] = useState<MacroHistoryPoint[]>([])
  // The window historyData answers — see the weight trend: a failed switch must not
  // leave 7d's averages under a 90d heading.
  const [historyDataPeriod, setHistoryDataPeriod] = useState<HistoryPeriod | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [chartWidth, setChartWidth] = useState(0)

  const chartBoxRef = useRef<HTMLElement | null>(null)
  // react-native-web's onLayout never reported this box, so on web it is observed directly.
  useEffect(() => {
    const box = chartBoxRef.current
    if (Platform.OS !== 'web' || !box) return
    const ro = new ResizeObserver(([e]) => setChartWidth(Math.floor(e.contentRect.width)))
    ro.observe(box)
    return () => ro.disconnect()
  }, [wide])

  // Only the latest request may write: 90d is a slower query than 7d, so a stale wide
  // answer could otherwise overwrite the narrow one the user just asked for.
  const historyRequest = useRef(0)
  const loadHistory = useCallback(() => {
    const id = ++historyRequest.current
    setHistoryLoading(true)
    const days = historyPeriod === '7d' ? 7 : historyPeriod === '30d' ? 30 : 90
    return client.foodAPI
      .history(days)
      .then((data) => {
        if (id !== historyRequest.current) return
        setHistoryData((data as MacroHistoryPoint[]) || [])
        setHistoryDataPeriod(historyPeriod)
        setHistoryError(null)
      })
      .catch((err) => { if (id === historyRequest.current) setHistoryError({ key: 'errors.unknown', cause: err }) })
      .finally(() => { if (id === historyRequest.current) setHistoryLoading(false) })
  }, [historyPeriod])
  useEffect(() => { loadHistory() }, [loadHistory])

  // Trends: average daily macros over the loaded history window — only the days that
  // answer the window now on screen.
  const historyPoints = historyDataPeriod === historyPeriod ? historyData : []
  const histDays = historyPoints.length
  // The average of nothing is not 0 g: with no days loaded the tiles read "—".
  const avgMacro = (key: 'protein' | 'carbs' | 'fat') =>
    histDays ? String(Math.round(historyPoints.reduce((s, d) => s + (d[key] || 0), 0) / histDays)) : '—'
  // Chart width: prefer the measured value. On native, seed a computed fallback (window − Screen
  // px-5 − Card p-4 = 72) so the chart renders immediately on first switch to Trends instead of
  // waiting for an onLayout that doesn't reliably fire on the view-swap. On web the content
  // column is narrower than the window, so the fallback would overflow the card: wait for the
  // measurement.
  const chartW = chartWidth || (Platform.OS === 'web' ? 0 : Math.max(0, windowWidth - 72))

  // Daily-average macros over the selected history window
  const averages = (
    <View className="gap-2">
      <Label className="px-1">{t('food.trends.dailyAverage', { period: historyPeriod })}</Label>
      <View className="flex-row gap-3">
        {([
          { label: t('food.macro.protein'), key: 'protein', color: MACRO_COLORS.protein },
          { label: t('food.macro.carbs'), key: 'carbs', color: MACRO_COLORS.carbs },
          { label: t('food.macro.fat'), key: 'fat', color: MACRO_COLORS.fat },
        ] as const).map(({ label, key, color }) => (
          <Card key={key} className="flex-1" style={{ paddingHorizontal: 12 }}>
            <View className="mb-2 flex-row items-center gap-1.5">
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
              <Label numberOfLines={1}>{label}</Label>
            </View>
            {histDays === 0 && historyError ? (
              <StatFailure label={t('food.trends.averageFailed', { macro: label.toLowerCase() })} />
            ) : (
              <View className="flex-row items-end gap-1">
                <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>{avgMacro(key)}</AppText>
                {histDays ? <AppText variant="caption" color="muted" className="mb-0.5">g</AppText> : null}
              </View>
            )}
          </Card>
        ))}
      </View>
    </View>
  )

  // Macro history
  const historyCard = (
    <Card>
      <SectionHeader
        title={t('food.history.title')}
        right={<View style={{ width: 150 }}><SegmentedControl size="sm" options={HISTORY_OPTIONS} value={historyPeriod} onChange={setHistoryPeriod} /></View>}
        className="mb-4"
      />
      <View ref={(el) => { chartBoxRef.current = el as unknown as HTMLElement | null }} onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
        {historyLoading ? (
          <View className="h-48 items-center justify-center">
            <AppText variant="caption" color="muted">{t('food.history.loading')}</AppText>
          </View>
        ) : historyPoints.length === 0 && historyError ? (
          <ErrorState title={t('food.history.loadFailed')} message={uiMessage(historyError)} onRetry={() => { void loadHistory() }} />
        ) : historyPoints.length === 0 ? (
          <View className="h-48 items-center justify-center gap-2">
            <CalendarDays size={32} color={colors.txMuted} style={{ opacity: 0.4 }} />
            <AppText variant="caption" color="muted">{t('food.history.empty')}</AppText>
          </View>
        ) : chartW === 0 ? null : (
          <MacroHistoryChart data={historyPoints} width={chartW} height={wide ? 300 : 220} />
        )}
      </View>
      {/* Legend */}
      <View className="mt-4 flex-row justify-center gap-4">
        {[
          { color: MACRO_COLORS.protein, label: t('food.macro.protein') },
          { color: MACRO_COLORS.carbs, label: t('food.macro.carbs') },
          { color: MACRO_COLORS.fat, label: t('food.macro.fat') },
        ].map((m) => (
          <View key={m.label} className="flex-row items-center gap-1.5">
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: m.color }} />
            <AppText variant="caption" color="muted">{m.label}</AppText>
          </View>
        ))}
      </View>
    </Card>
  )

  const back = () => (router.canGoBack() ? router.back() : router.replace('/nutrition'))

  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 + barInset }}>
        <View className="gap-4 pt-4">
          <PageHeader back={{ onPress: back, label: t('common.goBack') }} title={t('food.view.trends')} />
          {averages}
          {historyCard}
        </View>
      </ScrollView>
    </Screen>
  )
}
