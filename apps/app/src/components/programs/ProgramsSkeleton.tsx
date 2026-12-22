import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Plus } from '../ui/icons'
import { IconButton, ListScreenSkeleton } from '../ui'
import { TrainHeader } from '../shell/TabHeader'

// Initial-load skeleton for the Programs list — a thin wrapper over the shared
// ListScreenSkeleton (header · 2 stats · search · card rows), matching the Programs
// layout so content fills into its own shape rather than popping after a blank/spinner.
// The PageHeader + its "New Program" action are the REAL controls, live immediately;
// only the data-shaped regions are placeholders. Mirrors WorkoutsSkeleton.
export function ProgramsSkeleton() {
  const { t } = useTranslation()
  return (
    <ListScreenSkeleton
      statCount={2}
      header={<TrainHeader part="plan" action={
        <IconButton
          icon={Plus}
          label={t('programs.newProgram')}
          variant="solid"
          size="md"
          onPress={() => router.push('/programs/new')}
        />
      } />}
    />
  )
}
