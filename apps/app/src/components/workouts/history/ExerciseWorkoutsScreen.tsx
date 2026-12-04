import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { router, useLocalSearchParams, type Href } from 'expo-router'
import { apiErrorMessage, useServerList, useTranslation, type Exercise, type ExerciseSummary } from '@lyftr/shared'
import { AppText, Button, Card, EmptyState, ErrorState, IconButton, Screen, SkeletonList, scrollBleed } from '../../ui'
import { ArrowLeft, History } from '../../ui/icons'
import { client, useSettingsStore } from '../../../lib/lyftr'
import { useSessionPillInset } from '../SessionPill'
import { WorkoutRow } from './WorkoutRow'

const PAGE = 20

// Every workout with one exercise, newest first, a page at a time. Mounted by a thin route in
// each tab stack (like the exercise page itself), so back stays inside the tab.
export function ExerciseWorkoutsScreen({ backFallback }: { backFallback: Href }) {
  const { t } = useTranslation()
  const pillInset = useSessionPillInset()
  const { exerciseId } = useLocalSearchParams<{ exerciseId: string }>()
  const id = Number(exerciseId)
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const [exercise, setExercise] = useState<Exercise | null>(null)
  const [summary, setSummary] = useState<ExerciseSummary | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [summaryKey, setSummaryKey] = useState(0)
  useEffect(() => { fetchSettings() }, [fetchSettings])
  useEffect(() => {
    let cancelled = false
    client.exerciseAPI.get(id).then((e) => { if (!cancelled) setExercise(e) }).catch(() => {})
    return () => { cancelled = true }
  }, [id])
  // Whether rows read "12 reps" or "100 × 12" depends on the summary, so rows wait for it.
  useEffect(() => {
    let cancelled = false
    setSummary(null)
    setSummaryError(null)
    client.exerciseAPI.getSummary(id).then((s) => { if (!cancelled) setSummary(s) }).catch((e) => { if (!cancelled) setSummaryError(apiErrorMessage(e, t('exercises.history.loadFailed'))) })
    return () => { cancelled = true }
  }, [id, summaryKey, t])

  const fetcher = useCallback((offset: number, limit: number) => client.exerciseAPI.getWorkouts(id, offset, limit), [id])
  const { items, loadMore, hasMore, loading, initialLoading, error, retry } = useServerList({ fetcher, pageSize: PAGE, deps: [id] })

  // Load more is disabled while it loads, which drops keyboard focus on web; hand it to the first
  // new row once the page arrives, so a keyboard user carries on where the list grew.
  const rowRefs = useRef<(ComponentRef<typeof View> | null)[]>([])
  const focusFrom = useRef<number | null>(null)
  const pressLoadMore = () => { focusFrom.current = items.length; loadMore() }
  useEffect(() => {
    const from = focusFrom.current
    if (from == null || loading) return
    focusFrom.current = null
    if (Platform.OS === 'web' && items.length > from) (rowRefs.current[from] as unknown as HTMLElement | null)?.focus()
  }, [items.length, loading])

  const detail = `${String(backFallback)}/exercise/${id}`
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(detail as unknown as Href))
  const bodyweight = summary?.bodyweight ?? false
  const retryAll = () => setSummaryKey((k) => k + 1)

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 + pillInset }}>
        <View className="gap-4 py-4">
          <View className="flex-row items-center gap-3">
            <IconButton icon={ArrowLeft} label={t('common.goBack')} variant="ghost" size="md" onPress={goBack} />
            <View className="min-w-0 flex-1">
              <AppText variant="title" numberOfLines={2}>{t('exercises.history.list.title', { name: exercise?.name ?? '' }).trim()}</AppText>
            </View>
          </View>
          {initialLoading || (!summary && !summaryError) ? (
            <SkeletonList count={6} avatar={48} lines={2} />
          ) : summaryError ? (
            <Card className="rounded-2xl">
              <ErrorState title={t('exercises.history.loadFailed')} message={summaryError} onRetry={retryAll} />
            </Card>
          ) : error && items.length === 0 ? (
            <Card className="rounded-2xl">
              <ErrorState title={t('exercises.history.loadFailed')} message={error} onRetry={retry} />
            </Card>
          ) : items.length === 0 ? (
            <Card className="rounded-2xl">
              <EmptyState compact icon={History} title={t('exercises.history.empty.title')} subtitle={t('exercises.history.empty.body')} />
            </Card>
          ) : (
            <Card className="rounded-2xl py-1">
              {items.map((entry, i) => (
                <WorkoutRow key={entry.workout_id} ref={(el) => { rowRefs.current[i] = el }} entry={entry} unit={unit} bodyweight={bodyweight} divider={i < items.length - 1 || hasMore || !!error} />
              ))}
              {error ? <ErrorState title={t('exercises.history.loadFailed')} message={error} onRetry={retry} /> : null}
              {hasMore && !error ? (
                <View className="items-center py-3">
                  <Button title={t('exercises.history.list.loadMore')} variant="secondary" loading={loading} onPress={pressLoadMore} />
                </View>
              ) : null}
            </Card>
          )}
        </View>
      </ScrollView>
    </Screen>
  )
}
