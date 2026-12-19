import { memo, useCallback, useMemo, useEffect, useRef, useState, type ComponentProps } from 'react'
import { AccessibilityInfo, ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, View } from 'react-native'
import { router, useFocusEffect, type Href } from 'expo-router'
import { Award, CheckCircle2, ChevronRight, Dumbbell, Library, Plus, RotateCcw, Smartphone, TrendingUp } from '../../../src/components/ui/icons'
import { format } from 'date-fns'
import { weightShort, defaultDistanceUnit, workoutDay, useTranslation, type OutboxEntry, type Workout } from '@lyftr/shared'
import { AppText, Button, Card, EmptyState, ErrorState, IconButton, StatFailure, Label, PageHeader, Screen, scrollBleed, SearchField, Toast, interactive, linkProps, useCardGrid } from '../../../src/components/ui'
import { PRESS } from '../../../src/components/ui/interaction'
import { PendingWorkoutRow, PendingWorkouts } from '../../../src/components/workouts/PendingWorkoutRow'
import { WorkoutCard } from '../../../src/components/workouts/WorkoutCard'
import { WorkoutsSkeleton } from '../../../src/components/workouts/WorkoutsSkeleton'
import { useServerInfiniteList } from '../../../src/hooks/useServerInfiniteList'
import { client, flushOutbox, useSettingsStore, useWorkoutSession } from '../../../src/lib/lyftr'
import { usePendingUploads } from '../../../src/lib/pendingUploads'
import { useWorkoutOutcome } from '../../../src/lib/workoutOutcome'
import { useTheme } from '../../../src/theme/useTheme'
import { useSessionPillInset } from '../../../src/components/workouts/SessionPill'
import { useStableCallback } from '../../../src/hooks/useStableCallback'

type ListItem = { kind: 'workout'; workout: Workout } | { kind: 'pending'; entry: OutboxEntry }

// Cross-tab jump (workouts → programs): router.navigate, not push (push stacks a second copy on a
// tab mid-task); lib/tabStacks decides what the target tab's stack becomes.
const programHref = (id: number) => `/programs/${id}` as unknown as Href

// Module-level so a render does not make a new component type (an inline one rebuilt every gap).
const CardGap = memo(function CardGap() {
  return <View className="h-3" />
})

// Memoised with stable callbacks: typing in the search box re-rendered every card before.
// Fade the stale rows while a new search revalidates (they swap in place when the fresh page
// lands); the search field above stays full-opacity and interactive.
const WorkoutRow = memo(function WorkoutRow({ workout, unit, distanceUnit, dim, cellStyle, onOpen, onDeleted }: {
  workout: Workout
  unit: string
  distanceUnit: string
  dim: boolean
  cellStyle: ComponentProps<typeof View>['style']
  onOpen: (id: number) => void
  onDeleted: () => void
}) {
  return (
    <View style={[{ opacity: dim ? 0.5 : 1 }, cellStyle]}>
      <WorkoutCard workout={workout} unit={unit} distanceUnit={distanceUnit} onPress={() => onOpen(workout.id)} onDeleted={onDeleted} />
    </View>
  )
})

export default function Workouts() {
  const pillInset = useSessionPillInset()
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const unit = weightShort(settings.weight_unit)
  const dUnit = settings.distance_unit ?? defaultDistanceUnit(settings.weight_unit)
  const { accent, colors } = useTheme()
  const grid = useCardGrid({ lg: 2 })

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  // Confirmation toast on arrival from a finished/discarded session (the courier is the
  // one-shot useWorkoutOutcome store, set during teardown before we navigate here).
  const outcome = useWorkoutOutcome((s) => s.outcome)
  const clearOutcome = useWorkoutOutcome((s) => s.clear)
  const restoreSession = useWorkoutSession((s) => s.restoreSession)

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  // Debounce search so we don't fire a request on every keystroke. 250ms sits in the
  // research-backed 200–300ms sweet spot (>300ms starts to feel laggy).
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250)
    return () => clearTimeout(t)
  }, [search])

  const fetcher = useCallback(
    (offset: number, limit: number) =>
      client.workoutAPI.list({ offset, limit, q: debouncedSearch || undefined }),
    [debouncedSearch]
  )
  const {
    items: workouts, loadMore, hasMore, loading, initialLoading, refreshing, reload,
    error: listError, retry: retryList,
  } = useServerInfiniteList<Workout>({ fetcher, deps: [debouncedSearch] })
  // An upload that lands (from Upload now, a trigger, or Finish's own late answer) takes its
  // card away; the new workout belongs in the list without a pull.
  const pendingEntries = usePendingUploads()
  const pendingCount = pendingEntries.length
  const lastPending = useRef(pendingCount)
  useEffect(() => {
    if (pendingCount < lastPending.current) reload()
    lastPending.current = pendingCount
  }, [pendingCount, reload])
  useEffect(() => {
    if (outcome?.kind === 'queued' && Platform.OS !== 'web') {
      AccessibilityInfo.announceForAccessibility(`${t('outbox.queuedTitle')}. ${t('outbox.queuedDescription')}`)
    }
  }, [outcome, t])
  const openWorkout = useStableCallback((id: number) => router.push(`/workouts/${id}`))
  const onDeleted = useStableCallback(() => { reload() })
  const cellStyle = grid.cellStyle
  // Workouts not on the server yet sit in the list at their own date, drawn by the same row.
  // A search is about the server's workouts, so it leaves them out.
  const rows = useMemo<ListItem[]>(() => {
    const queued: ListItem[] = debouncedSearch ? [] : pendingEntries.map((entry) => ({ kind: 'pending', entry }))
    const saved: ListItem[] = workouts.map((workout) => ({ kind: 'workout', workout }))
    const at = (i: ListItem) => Date.parse(i.kind === 'pending' ? String(i.entry.payload.started_at ?? i.entry.queued_at) : i.workout.started_at) || 0
    return [...queued, ...saved].sort((a, b) => at(b) - at(a))
  }, [pendingEntries, workouts, debouncedSearch])
  const renderRow = useCallback(
    ({ item }: { item: ListItem }) => item.kind === 'pending' ? (
      <View style={cellStyle}><PendingWorkoutRow entry={item.entry} unit={unit} distanceUnit={dUnit} /></View>
    ) : (
      <WorkoutRow workout={item.workout} unit={unit} distanceUnit={dUnit} dim={refreshing} cellStyle={cellStyle} onOpen={openWorkout} onDeleted={onDeleted} />
    ),
    [unit, dUnit, refreshing, cellStyle, openWorkout, onDeleted],
  )

  // The stack keeps this screen mounted under the detail screen, so a delete made
  // there doesn't remount us the way the web SPA's re-navigation does — refetch on
  // re-focus instead. Skip the first focus: the hook's deps-effect already fetched.
  const focusedOnce = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true
        return
      }
      reload()
    }, [reload])
  )

  // Pull-to-refresh: drive the native RefreshControl spinner off the reload promise.
  // Which query the rows on screen answer. Keeping the previous results while a new
  // search runs is right — until that search fails, at which point the field says one
  // thing and the rows below it another. Then they are not stale, they are a different
  // query's answer, and the error takes their place.
  const [answeredQuery, setAnsweredQuery] = useState('')
  // Keyed on the hook's own loading flag, which is already true by the time this runs
  // for a new query — `refreshing` is not, so this marked a query answered before its
  // request had left, and a failure then kept the previous query's rows on screen.
  useEffect(() => {
    if (!loading && listError == null) setAnsweredQuery(debouncedSearch)
  }, [loading, listError, debouncedSearch])
  const queryAnswered = listError == null || answeredQuery === debouncedSearch

  const [pulling, setPulling] = useState(false)
  const onPullRefresh = useCallback(async () => {
    setPulling(true)
    await Promise.all([reload(), flushOutbox(true)])
    setPulling(false)
  }, [reload])

  // Skeleton (not the barbell loader) for the list's first load: content-shaped
  // placeholders read as faster and match where the real cards will land.

  // Post-session confirmation. Saved = quiet success; discarded = tap-to-undo
  // (restores the exact session snapshot and drops you back into it). Built before the
  // early return so a list that fails to load does not swallow the outcome of a session.
  const outcomeToast = outcome ? (
    outcome.kind === 'queued' ? (
      <Toast
        variant="default"
        icon={Smartphone}
        title={t('outbox.queuedTitle')}
        description={t('outbox.queuedDescription')}
        onDismiss={clearOutcome}
      />
    ) : outcome.kind === 'saved' ? (
      outcome.progression ? (
        <Toast
          variant={outcome.progression.is_pr ? 'warning' : 'success'}
          icon={outcome.progression.is_pr ? Award : TrendingUp}
          title={outcome.progression.is_pr ? t('workouts.toast.newPr', { name: outcome.progression.program_name }) : t('workouts.toast.newTargets', { name: outcome.progression.program_name })}
          description={t('workouts.toast.reviewUpdates', { count: outcome.progression.count })}
          onPress={() => {
            const programId = outcome.progression!.program_id
            clearOutcome()
            router.navigate(programHref(programId))
          }}
          onDismiss={clearOutcome}
        />
      ) : (
        <Toast
          variant="success"
          icon={CheckCircle2}
          title={t('workouts.toast.saved')}
          description={t('workouts.toast.tapToView')}
          onPress={() => {
            clearOutcome()
            router.push(`/workouts/${outcome.workoutId}`)
          }}
          onDismiss={clearOutcome}
        />
      )
    ) : (
      <Toast
        variant="default"
        icon={RotateCcw}
        title={t('workouts.toast.discarded')}
        description={t('workouts.toast.tapToUndo')}
        onPress={() => {
          restoreSession(outcome.session)
          clearOutcome()
          router.push('/workouts/active')
        }}
        onDismiss={clearOutcome}
      />
    )
  ) : null

  // Held back to here so a queued workout's toast shows even while the list is still loading
  // (a dead network keeps it loading for as long as the request timeout).
  if (initialLoading) return <WorkoutsSkeleton>{outcomeToast}</WorkoutsSkeleton>

  // Nothing arrived, so there is no screen to draw around the failure. One error for the
  // page, under the same title; a later page failing under loaded rows is the footer's.
  //
  // Not while a search is running, though: taking the whole screen takes the field the
  // query was typed into, so the query cannot be cleared or changed and retry can only
  // re-run the request that just failed. A search that fails keeps its search bar.
  if (listError && workouts.length === 0 && !debouncedSearch) {
    return (
      <Screen>
        <View className="flex-1 gap-5 py-4">
          <PageHeader title={t('workouts.list.title')} subtitle={t('workouts.list.subtitle')} />
          <PendingWorkouts />
          <ErrorState size="page" title={t('workouts.list.loadFailed')} message={listError} onRetry={retryList} retrying={loading} />
        </View>
        {outcomeToast}
      </Screen>
    )
  }

  const now = new Date()
  const mayHaveMore = hasMore || listError != null
  // Nothing loaded and the read failed: these tiles have no figure to round down to.
  // "0+ logged" is true of every account that ever existed, which is another way of
  // saying nothing. Reached with a search on screen; otherwise the page error owns this.
  const countsUnknown = listError != null && (workouts.length === 0 || !queryAnswered)
  const month = format(now, 'yyyy-MM')
  const thisMonth = workouts.filter((w) => workoutDay(w).startsWith(month)).length
  const oldestLoadedDay = workouts.length > 0 ? workoutDay(workouts[workouts.length - 1]) : null
  const monthCountKnown = !mayHaveMore || (oldestLoadedDay != null && oldestLoadedDay < `${month}-01`)
  const stats = [
    // These summarize the *loaded* items; while pages remain, the total is a lower bound.
    // A failed page counts as "pages remain": the hook drops hasMore on error, and
    // without listError here a dropped connection made the count look more certain.
    { label: t('workouts.stats.total'), failed: t('workouts.stats.totalFailed'), value: mayHaveMore ? `${workouts.length}+` : String(workouts.length), unit: t('workouts.stats.logged') },
    {
      label: t('workouts.stats.thisMonth'),
      failed: t('workouts.stats.thisMonthFailed'),
      // The month the workout was logged in, not the month its UTC instant lands in —
      // a session near a month boundary belongs to the month the lifter trained in.
      // Newest-first paging means we have seen the whole month only once a loaded row
      // predates it; until then the count is a lower bound and says so, like Total.
      value: monthCountKnown ? String(thisMonth) : `${thisMonth}+`,
      // A lower bound ("1+") reads as plural.
      unit: t('workouts.stats.sessions', { count: monthCountKnown ? thisMonth : Math.max(thisMonth, 2) }),
    },
    {
      label: t('workouts.stats.avgTime'),
      failed: t('workouts.stats.avgTimeFailed'),
      value:
        workouts.length > 0
          ? String(Math.round(workouts.reduce((sum, w) => sum + w.duration, 0) / workouts.length / 60))
          : '—',
      unit: t('workouts.stats.min'),
    },
  ]

  const browseRow = (
    <Pressable
      {...linkProps('/workouts/exercises', () => router.push('/workouts/exercises'))}
      accessibilityLabel={t('workouts.list.browseExercises')}
      className={`flex-row items-center gap-3 rounded-xl border border-surface-border bg-surface-raised p-3.5 ${PRESS.card} ${grid.wide ? 'flex-1' : ''} ${interactive('hover:border-brand-500/40')}`}
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl border border-brand-500/20 bg-brand-500/10">
        <Library size={20} color={accent} strokeWidth={2} />
      </View>
      <View className="flex-1">
        <AppText variant="bodySemibold">{t('workouts.list.browseExercises')}</AppText>
        <AppText variant="caption" color="muted" numberOfLines={1}>{t('exercises.browse.subtitle')}</AppText>
      </View>
      <ChevronRight size={16} color={colors.txMuted} />
    </Pressable>
  )

  // Summary — web's 3-card grid. Dimmed while a new search revalidates: the stats summarize
  // the loaded items, so they're stale mid-search — fading them (and the rows below) signals
  // "updating" without a blank flash. Tighter horizontal padding than Card's default:
  // three-up columns are narrow and the uppercase wide-tracked label truncates at p-4.
  const statTiles = stats.map((s) => (
    <Card key={s.label} className="flex-1 rounded-2xl" style={{ paddingHorizontal: 12 }}>
      <Label className="mb-2" numberOfLines={1}>{s.label}</Label>
      {countsUnknown ? (
        <StatFailure label={s.failed} />
      ) : (
      <View className="flex-row items-end gap-1">
        <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
          {s.value}
        </AppText>
        <AppText variant="caption" color="muted" className="mb-0.5" numberOfLines={1}>
          {s.unit}
        </AppText>
      </View>
      )}
    </Card>
  ))

  return (
    <Screen maxWidth={grid.wide ? 'wide' : undefined}>
      <FlatList
        key={grid.key}
        numColumns={grid.numColumns}
        columnWrapperStyle={grid.columnWrapperStyle}
        data={queryAnswered ? rows : []}
        keyExtractor={(i) => (i.kind === 'pending' ? i.entry.client_id : String(i.workout.id))}
        style={scrollBleed} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 + pillInset }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        // IntersectionObserver-sentinel replacement: fetch the next page as the user
        // nears the end (threshold 0.5 ≈ the web's 200px rootMargin pre-fetch).
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl refreshing={pulling} onRefresh={onPullRefresh} tintColor={accent} colors={[accent]} />
        }
        ItemSeparatorComponent={CardGap}
        ListHeaderComponent={
          <View className="gap-5 py-4">
            <PageHeader
              title={t('workouts.list.title')}
              subtitle={t('workouts.list.subtitle')}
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

            {/* A labelled row, not a header icon: the exercise library is a place to go, and an
                unlabelled glyph beside the plus did not say where. On a wide screen it takes the
                first of four columns beside the stat tiles. */}
            {grid.wide ? (
              <View className="flex-row gap-3">
                {browseRow}
                <View className="flex-row gap-3" style={{ flex: 3, opacity: refreshing ? 0.5 : 1 }}>
                  {statTiles}
                </View>
              </View>
            ) : (
              <>
                {browseRow}
                <View className="flex-row gap-3" style={{ opacity: refreshing ? 0.5 : 1 }}>
                  {statTiles}
                </View>
              </>
            )}

            {/* Reusable SearchField: leading search icon + a trailing slot that is a
                spinner while a new query fetches (previous results stay on screen and
                swap in place — no flash-to-zero) or a clear (×) button once there's text. */}
            <View>
              <SearchField
                value={search}
                onChangeText={setSearch}
                loading={refreshing}
                placeholder={t('workouts.list.searchPlaceholder')}
              />
            </View>
          </View>
        }
        renderItem={renderRow}
        ListEmptyComponent={
          loading ? undefined : listError ? (
            // Reached only with a search on screen (the early return covers the rest):
            // "No workouts found" would blame the query for a request that never landed.
            <ErrorState title={t('workouts.list.loadFailed')} message={listError} onRetry={retryList} retrying={loading} />
          ) : (
            <EmptyState
              icon={Dumbbell}
              title={t(debouncedSearch ? 'workouts.list.empty.title' : 'workouts.list.empty.titleNone')}
              subtitle={debouncedSearch ? t('common.tryDifferentSearch') : t('workouts.list.empty.startOrLogHint')}
              action={debouncedSearch ? undefined : <Button title={t('workouts.start.title')} link={linkProps('/workouts/start', () => router.push('/workouts/start'))} />}
            />
          )
        }
        ListFooterComponent={
          listError && workouts.length > 0 ? (
            <ErrorState title={t('workouts.list.loadFailed')} message={listError} onRetry={retryList} retrying={loading} />
          ) : hasMore && loading && workouts.length > 0 ? (
            <View className="items-center py-3">
              <ActivityIndicator size="small" color={accent} />
            </View>
          ) : undefined
        }
      />

      {outcomeToast}
    </Screen>
  )
}
