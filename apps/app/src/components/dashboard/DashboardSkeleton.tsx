import { Platform, ScrollView, useWindowDimensions, View } from 'react-native'
import { formatDate } from '@lyftr/shared'
import { AppText, Screen, scrollBleed, Skeleton } from '../ui'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { rackSize } from './Rack'

// Home while it loads: the date it already knows, and the shapes of the day's name, the week, the
// button and the two lines, at their own sizes, so nothing moves as they arrive.
export function DashboardSkeleton() {
  const { lg } = useBreakpoint()
  const { height } = useWindowDimensions()
  const wide = Platform.OS === 'web' && lg
  const size = rackSize({ wide, short: height < 700 })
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
            <View className="mt-3 justify-end" style={{ height: size.height }}>
              <View className="mb-[36px]"><Skeleton height={12} radius={6} /></View>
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
