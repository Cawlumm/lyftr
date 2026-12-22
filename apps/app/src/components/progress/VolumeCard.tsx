import { useState } from 'react'
import { View } from 'react-native'
import { calcVolume, displayVolume, formatDay, useTranslation, workoutDay, type Workout } from '@lyftr/shared'
import { AppText, Card, SectionHeader, SegmentedControl } from '../ui'
import { Dumbbell, TrendingUp } from '../ui/icons'
import { VolumeBarChart } from '../dashboard/DashboardCharts'
import { useTheme } from '../../theme/useTheme'

const VOL_OPTIONS = [
  { value: '7' as const, label: '7' }, { value: '14' as const, label: '14' }, { value: '30' as const, label: '30' },
]

/** Weight moved, workout by workout. `workouts` newest first. */
export function VolumeCard({ workouts, unit, wUnit, wide }: { workouts: Workout[]; unit: string; wUnit: string; wide: boolean }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [volumePeriod, setVolumePeriod] = useState<'7' | '14' | '30'>('7')
  const [chartWidth, setChartWidth] = useState(0)
  const chartData = workouts.slice(0, Number(volumePeriod)).reverse().map((w) => ({
    date: formatDay(workoutDay(w), 'numericMonthDay'),
    volume: displayVolume(calcVolume(w), unit),
    name: w.name,
  }))
  return (
    <Card>
      <SectionHeader
        icon={TrendingUp}
        title={t('home.volume.title')}
        right={<View style={{ width: 132 }}><SegmentedControl size="sm" options={VOL_OPTIONS} value={volumePeriod} onChange={setVolumePeriod} /></View>}
        className="mb-3"
      />
      {chartData.length === 0 ? (
        <View className="items-center justify-center gap-2 py-10">
          <Dumbbell size={26} color={colors.txMuted} style={{ opacity: 0.4 }} />
          <AppText variant="caption" color="muted">{t('home.volume.empty')}</AppText>
        </View>
      ) : (
        <View onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
          <VolumeBarChart data={chartData} width={chartWidth} unit={wUnit} height={wide ? 200 : 150} />
        </View>
      )}
    </Card>

  )
}
