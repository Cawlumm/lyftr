import { View } from 'react-native'
import { router } from 'expo-router'
import { relativeDayLabel, useTranslation, type HistoryRow } from '@lyftr/shared'
import { AppText, ErrorState, linkProps, Skeleton } from '../ui'
import { GUTTER } from '../ui/ContentColumn'
import { TextLink } from './TextLink'
import { WallBar } from './WallBar'

// The last workout, under the plan: what was done last is what says what to do next.
export function LastWorkout({ row, unit, width, bleed, error, onRetry, onDeleted }: {
  /** Undefined while reading, null when there is none. */
  row: HistoryRow | null | undefined
  unit: string
  width: number
  bleed: boolean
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
          : <WallBar
              row={row} when={relativeDayLabel(row.day)} unit={unit} width={width} bleed={bleed ? GUTTER : 0}
              href={`/workouts/${row.id}`} onPress={() => router.navigate(`/workouts/${row.id}`)} onDeleted={onDeleted}
            />}
    </View>
  )
}
