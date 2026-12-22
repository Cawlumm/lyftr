import { Text, View } from 'react-native'
import { muscleBalanceSets, muscleHex, muscleRoast, useTranslation, type Workout } from '@lyftr/shared'
import { AppText, Card, SectionHeader } from '../ui'
import { Dumbbell } from '../ui/icons'
import { MuscleDonut, MuscleSparkline } from '../dashboard/DashboardCharts'
import { muscleLabel } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import { ProgressBar } from './ProgressBar'

/** Which muscles the sets went to. */
export function MuscleCard({ workouts }: { workouts: Workout[] }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const muscleMap = new Map<string, number>()
  workouts.forEach((w) => {
    (w.exercises ?? []).forEach((ex) => {
      const n = muscleBalanceSets(ex)
      if (n === 0) return
      const mg = ex.exercise?.muscle_group || 'other'
      muscleMap.set(mg, (muscleMap.get(mg) || 0) + n)
    })
  })
  const muscleData = Array.from(muscleMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, value]) => ({ name, value }))
  const totalMuscSets = muscleData.reduce((s, d) => s + d.value, 0)

  const sparklineWorkouts = workouts.slice(0, 10).reverse()
  const muscleSparklines = new Map<string, number[]>()
  muscleData.forEach(({ name }) => {
    muscleSparklines.set(name, sparklineWorkouts.map((w) =>
      (w.exercises ?? [])
        .filter((ex) => ex.exercise?.muscle_group === name)
        .reduce((s, ex) => s + muscleBalanceSets(ex), 0)
    ))
  })
  const topMuscle = muscleData[0]?.name ?? null
  return (
    <Card>
      <SectionHeader
        icon={Dumbbell}
        title={t('home.muscle.title')}
        right={<AppText variant="caption" color="muted">{t('home.muscle.workouts', { count: workouts.length })}</AppText>}
        className="mb-1"
      />
      {topMuscle ? (
        <AppText variant="caption" color="muted" className="mb-3 italic">{muscleRoast(topMuscle)}</AppText>
      ) : (
        <AppText variant="caption" color="muted" className="mb-3">{t('home.muscle.empty')}</AppText>
      )}
      {muscleData.length === 0 ? (
        <View className="items-center justify-center gap-2 py-6">
          <Dumbbell size={26} color={colors.txMuted} style={{ opacity: 0.3 }} />
          <AppText variant="caption" color="muted">{t('home.muscle.noData')}</AppText>
        </View>
      ) : (
        <View className="items-center gap-4">
          <MuscleDonut data={muscleData} total={totalMuscSets} colorFor={muscleHex} size={168} />
          <View className="w-full gap-2.5">
            {muscleData.map((d) => {
              const pct = Math.round((d.value / totalMuscSets) * 100)
              const isTop = d.name === topMuscle
              const values = muscleSparklines.get(d.name) ?? []
              const color = muscleHex(d.name)
              return (
                <View key={d.name}>
                  <View className="mb-0.5 flex-row items-center gap-2">
                    <View className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                    <Text className={`flex-1 text-xs capitalize ${isTop ? 'font-sans-semibold text-tx-primary' : 'text-tx-secondary'}`} numberOfLines={1}>
                      {muscleLabel(d.name)}{isTop ? <Text className="text-[9px] uppercase text-tx-muted">{` ${t('home.muscle.top')}`}</Text> : null}
                    </Text>
                    <MuscleSparkline values={values} color={color} isTop={isTop} />
                    <Text className="w-16 text-right text-xs text-tx-muted" style={{ fontVariant: ['tabular-nums'] }}>{d.value} · {pct}%</Text>
                  </View>
                  <ProgressBar pct={pct} color={color} opacity={isTop ? 1 : 0.6} />
                </View>
              )
            })}
          </View>
        </View>
      )}
    </Card>

  )
}
