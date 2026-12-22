import type { ReactNode } from 'react'
import { useTranslation } from '@lyftr/shared'
import { router } from 'expo-router'
import { View } from 'react-native'
import { Plus } from '../ui/icons'
import { IconButton, Screen, Skeleton } from '../ui'
import { TrainHeader } from '../shell/TabHeader'
import { PendingWorkouts } from './PendingWorkoutRow'

// History's first load: the wall's own shapes. The header and the log button are the real ones, and
// workouts still on the phone never wait for the server.
export function WorkoutsSkeleton({ children }: { children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Screen>
      <View className="flex-1 gap-4 py-4">
        <TrainHeader part="history" action={<IconButton icon={Plus} label={t('workouts.list.logWorkout')} variant="ghost" size="md" onPress={() => router.push('/workouts/new')} />} />
        <PendingWorkouts />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={66} radius={16} />)}
      </View>
      {children}
    </Screen>
  )
}
