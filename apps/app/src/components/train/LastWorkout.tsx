import { View } from 'react-native'
import { router } from 'expo-router'
import { relativeDayLabel, useTranslation, type HistoryRow } from '@lyftr/shared'
import { AppText, ErrorState, linkProps, Skeleton } from '../ui'
import { TextLink } from './TextLink'
import { WorkoutRow } from './WorkoutRow'

// The last workout, on Home.
export function LastWorkout({ row, unit, error, onRetry, onDeleted }: {
  /** Undefined while reading, null when there is none. */
  row: HistoryRow | null | undefined
  unit: string
  error: string
  onRetry: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  if (row === null) return null
  return (
    <View className="mt-6 gap-1">
      <View className="flex-row items-center justify-between gap-3">
        <AppText variant="heading">{t('train.last')}</AppText>
        <TextLink title={t('train.all')} label={`${t('train.all')}, ${t('nav.part.history')}`} link={linkProps('/workouts', () => router.navigate('/workouts'))} />
      </View>
      {error ? <ErrorState title={t('workouts.list.loadFailed')} message={error} onRetry={onRetry} />
        : !row ? <Skeleton height={66} radius={16} />
          : <WorkoutRow
              row={row} when={relativeDayLabel(row.day)} unit={unit}
              href={`/workouts/${row.id}`} onPress={() => router.navigate(`/workouts/${row.id}`)} onDeleted={onDeleted}
            />}
    </View>
  )
}
