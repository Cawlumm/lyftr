import { View } from 'react-native'
import { Screen, Skeleton } from '../../ui'

// A finished workout while it is read: its title, its bar and three exercises' sets.
export function WorkoutSkeleton() {
  return (
    <Screen maxWidth="medium">
      <View testID="workout-skeleton" className="gap-3 pt-16">
        <Skeleton width="60%" height={34} />
        <Skeleton width="45%" height={16} radius={6} />
        <Skeleton height={72} radius={20} />
        {[0, 1, 2].map((row) => (
          <View key={row} className="mt-3 gap-2">
            <Skeleton width="50%" height={18} radius={6} />
            <View className="flex-row gap-2">
              {[0, 1, 2].map((set) => <Skeleton key={set} width={56} height={56} radius={28} />)}
            </View>
          </View>
        ))}
      </View>
    </Screen>
  )
}
