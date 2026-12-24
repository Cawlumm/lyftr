import { View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Plus } from '../ui/icons'
import { IconButton, Screen, Skeleton } from '../ui'
import { TrainHeader } from '../shell/TabHeader'

// Plan's first load: the day's name, its lifts and the button, in their own shapes. The header and
// "New program" are the real ones, live at once.
export function ProgramsSkeleton() {
  const { t } = useTranslation()
  return (
    <Screen>
      <View className="gap-3 py-4">
        <TrainHeader part="plan" action={<IconButton icon={Plus} label={t('programs.newProgram')} variant="ghost" size="md" onPress={() => router.push('/programs/new')} />} />
        <Skeleton height={56} radius={16} width="60%" />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={62} radius={16} />)}
        <Skeleton height={56} radius={28} />
      </View>
    </Screen>
  )
}
