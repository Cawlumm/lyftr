import { View } from 'react-native'
import { Screen, Skeleton, SkeletonList } from '../ui'
import { ProgressHeader } from '../shell/TabHeader'

// The weight page's first load, in its own shape: the scale, the trend, the weigh-ins.
export function WeightSkeleton({ wide = false }: { wide?: boolean }) {
  const figures = (
    <View className="gap-4">
      <View className="items-center"><Skeleton width={226} height={215} radius={44} /></View>
      <Skeleton height={168} radius={20} />
      <Skeleton height={44} radius={999} />
    </View>
  )
  const list = <SkeletonList count={4} />
  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      <View className="gap-4 py-4">
        <ProgressHeader part="body" />
        {wide ? (
          <View className="flex-row items-start gap-14">
            <View className="min-w-0 flex-1">{figures}</View>
            <View className="min-w-0 flex-1">{list}</View>
          </View>
        ) : <>{figures}{list}</>}
      </View>
    </Screen>
  )
}
