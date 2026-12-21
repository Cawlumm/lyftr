import { Platform, ScrollView, View } from 'react-native'
import { Card, Screen, scrollBleed, Skeleton } from '../ui'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { ONE_THIRD, TWO_THIRDS } from './layout'

// A card section-header placeholder: brand-dot + title line, optional right control.
function CardHeaderSkel({ right }: { right?: boolean }) {
  return (
    <View className="mb-3 flex-row items-center justify-between">
      <View className="flex-row items-center gap-2">
        <Skeleton width={16} height={16} radius={5} />
        <Skeleton width={110} height={15} />
      </View>
      {right ? <Skeleton width={90} height={22} radius={10} /> : null}
    </View>
  )
}

// Initial-load skeleton for the Home/Dashboard — content-shaped placeholders laid out
// like the real screen (greeting · next workout · KPI strip · volume trend · consistency ·
// last workout · nutrition · muscle balance · weight; the phone runs next workout · this week · nutrition · weight · last workout · volume · consistency · muscle) so each section fills into its
// own shape instead of popping after a blank spinner. Mirrors WorkoutsSkeleton etc.
export function DashboardSkeleton() {
  // Same switch as the dashboard itself, so the placeholders stand where the cards will.
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const cell = wide ? 'flex-1' : ''

  const header = (
    <View className="flex-row items-start justify-between gap-3">
      <View className="flex-1 gap-2">
        <Skeleton width={150} height={11} />
        <Skeleton width={210} height={26} radius={8} />
      </View>
      <Skeleton width={40} height={40} radius={999} />
    </View>
  )

  // The next workout: label, title and picture, main button, quiet link
  const next = (
    <Card className="gap-3 rounded-[20px]">
      <Skeleton width={150} height={13} />
      <View className="flex-row items-center justify-between">
        <View className="gap-2">
          <Skeleton width={150} height={26} radius={8} />
          <Skeleton width={80} height={13} />
        </View>
        <Skeleton width={88} height={88} radius={22} />
      </View>
      <Skeleton height={56} radius={999} />
      <View className="items-center py-2"><Skeleton width={130} height={13} /></View>
    </Card>
  )

  // This week: title and count over seven day dots
  const thisWeek = (
    <Card className={`rounded-[20px] ${cell}`}>
      <View className="flex-row items-center justify-between">
        <Skeleton width={90} height={18} />
        <Skeleton width={110} height={14} />
      </View>
      <View className="mt-4 flex-row items-center justify-between">
        {Array.from({ length: 7 }).map((_, i) => (
          <View key={i} className="items-center gap-2">
            <Skeleton width={10} height={12} radius={4} />
            <Skeleton width={28} height={28} radius={999} />
          </View>
        ))}
      </View>
    </Card>
  )

  // A calories / protein tile: label + figure, icon, progress bar
  const statTile = (
    <Card className="flex-1 justify-between gap-4">
      <View className="flex-row items-start justify-between">
        <View className="gap-2">
          <Skeleton width={80} height={11} />
          <Skeleton width={110} height={34} radius={8} />
        </View>
        <Skeleton width={36} height={36} radius={12} />
      </View>
      <Skeleton height={6} radius={999} />
    </Card>
  )

  // Volume Trend
  const volume = (
    <Card>
      <CardHeaderSkel right />
      <Skeleton height={wide ? 200 : 130} radius={12} />
    </Card>
  )

  // Consistency heatmap
  const heatmap = (
    <Card>
      <CardHeaderSkel right />
      <Skeleton height={wide ? 192 : 92} radius={12} />
    </Card>
  )

  // Last workout: title + exercise rows
  const lastWorkout = (
    <Card className={`gap-3 ${cell}`}>
      <Skeleton width={180} height={15} />
      {Array.from({ length: wide ? 4 : 3 }).map((_, i) => (
        <View key={i} className="flex-row items-center gap-2.5">
          <Skeleton width={44} height={44} radius={12} />
          <View className="flex-1 gap-2">
            <Skeleton width="60%" height={13} />
            <Skeleton width={70} height={16} radius={5} />
          </View>
          <Skeleton width={56} height={12} />
        </View>
      ))}
    </Card>
  )

  // Muscle Balance: donut + legend rows
  const muscle = (
    <Card className={cell}>
      <CardHeaderSkel right />
      <View className="items-center gap-4">
        <Skeleton width={168} height={168} radius={999} />
        <View className="w-full gap-3">
          {Array.from({ length: wide ? 8 : 4 }).map((_, i) => (
            <Skeleton key={i} height={14} radius={7} />
          ))}
        </View>
      </View>
    </Card>
  )

  // Today's Nutrition: big number + macro bars
  const nutrition = (
    <Card className={`gap-3 ${cell}`}>
      <Skeleton width={140} height={15} />
      <Skeleton width={120} height={34} radius={8} />
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} height={14} radius={7} />
      ))}
    </Card>
  )

  // Weight card: number + sparkline
  const weight = (
    <Card className={`gap-3 ${cell}`}>
      <CardHeaderSkel right />
      <View className="flex-row items-center justify-between">
        <Skeleton width={90} height={26} radius={8} />
        <Skeleton width={32} height={32} radius={10} />
      </View>
      <Skeleton height={48} radius={10} />
    </Card>
  )

  return (
    <Screen maxWidth="wide">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        {wide ? (
          <View className="gap-5 py-4">
            {header}
            {next}
            <View className="flex-row gap-5">{thisWeek}{statTile}{statTile}</View>
            <View className="flex-row gap-5">{lastWorkout}{nutrition}</View>
            <View className="flex-row gap-5">
              <View style={ONE_THIRD}>{muscle}</View>
              <View className="gap-5" style={TWO_THIRDS}>{volume}{weight}</View>
            </View>
            {heatmap}
          </View>
        ) : (
          <View className="gap-5 py-4">
            {header}
            {next}
            {thisWeek}
            {nutrition}
            {weight}
            {lastWorkout}
            {volume}
            {heatmap}
            {muscle}
          </View>
        )}
      </ScrollView>
    </Screen>
  )
}
