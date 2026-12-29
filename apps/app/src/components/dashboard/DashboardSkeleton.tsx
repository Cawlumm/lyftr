import { Platform, ScrollView, View } from 'react-native'
import { formatDate } from '@lyftr/shared'
import { AppText, Screen, scrollBleed, Skeleton } from '../ui'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { heightFor } from '../stack/stage'

// Home while it loads: the date it already knows, and the shapes of the day's name, the stack, the week, the
// button and the two lines, at their own sizes, so nothing moves as they arrive.
export function DashboardSkeleton() {
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const lines = (
    <View className="gap-3">
      <Skeleton height={58} radius={16} />
      <Skeleton height={58} radius={16} />
    </View>
  )
  return (
    <Screen maxWidth={wide ? 'wide' : undefined} tallSky>
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View className="min-h-[48px] justify-center">
          <AppText variant="bodySemibold" color="secondary">{formatDate(new Date(), 'weekdayMonthDayLong')}</AppText>
        </View>
        <View className={wide ? 'flex-row gap-14' : ''}>
          <View className={wide ? 'flex-1' : ''}>
            <Skeleton width={180} height={43} radius={10} />
            <View className="mt-2"><Skeleton width={250} height={18} /></View>
            <View className="mt-3" style={{ height: heightFor(0, { most: 104, max: 270 }) }} />
            <View className="mt-4 h-[72px] flex-row items-center justify-around">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} width={38} height={38} radius={999} />)}
            </View>
            <View className="mt-[14px]"><Skeleton height={56} radius={999} /></View>
            <View className="mt-0.5 h-[44px] items-center justify-center"><Skeleton width={130} height={14} /></View>
          </View>
          <View className={wide ? 'flex-1' : ''}>{lines}</View>
        </View>
      </ScrollView>
    </Screen>
  )
}
