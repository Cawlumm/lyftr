import type { ReactNode } from 'react'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Plus } from '../ui/icons'
import { IconButton, ListScreenSkeleton, Skeleton, useCardGrid } from '../ui'
import { PendingWorkouts } from './PendingWorkoutRow'

// Initial-load skeleton for the Workouts list — a thin wrapper over the shared
// ListScreenSkeleton (header · 3 stats · search · card rows). The PageHeader + its
// "Log Workout" action are the REAL controls, live immediately; only the data-shaped
// regions are placeholders.
export function WorkoutsSkeleton({ children }: { children?: ReactNode }) {
  const { t } = useTranslation()
  const { wide } = useCardGrid({ lg: 2 })
  return (
    <ListScreenSkeleton
      title={t('workouts.list.title')}
      subtitle={t('workouts.list.subtitle')}
      statCount={3}
      above={
        <>
          {/* The Browse exercises card (40px tile + p-3.5), so the stats do not move on load. On a
              wide screen it sits beside the stat tiles instead, taking no row of its own. */}
          {wide ? null : <Skeleton height={68} radius={12} />}
          <PendingWorkouts />
        </>
      }
      overlay={children}
      action={
        <IconButton
          icon={Plus}
          label={t('workouts.list.logWorkout')}
          variant="solid"
          size="md"
          onPress={() => router.push('/workouts/new')}
        />
      }
    />
  )
}
