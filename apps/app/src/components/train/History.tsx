import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, FlatList, Platform, RefreshControl, useWindowDimensions, View } from 'react-native'
import { router, useFocusEffect, type Href } from 'expo-router'
import { Award, Calendar, CheckCircle2, Dumbbell, List, Plus, RotateCcw, Search, Smartphone, TrendingUp, X } from '../ui/icons'
import {
  addDays, formatDay, formatNumber, historyWeeks, otherYear, todayStr, weekStartOf, weightShort, useTranslation,
  type HistoryRow, type HistoryWeek, type OutboxEntry,
} from '@lyftr/shared'
import { rowOfWorkout } from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton, Screen, SearchField, Toast, linkProps } from '../ui'
import { edgeBleed, GUTTER } from '../ui/ContentColumn'
import { TrainHeader } from '../shell/TabHeader'
import { useTabBarInset } from '../shell/barLayout'
import { PendingWorkoutRow, PendingWorkouts } from '../workouts/PendingWorkoutRow'
import { WorkoutsSkeleton } from '../workouts/WorkoutsSkeleton'
import { useServerInfiniteList } from '../../hooks/useServerInfiniteList'
import { useStableCallback } from '../../hooks/useStableCallback'
import { EditNotices } from './EditNotices'
import { flushOutbox, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { pendingAsWorkout, usePendingUploads } from '../../lib/pendingUploads'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { readHistory } from '../../lib/historyRows'
import { useOnReceived } from '../../lib/received'
import { storage } from '../../lib/storage'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'
import { MonthView } from './MonthView'
import { WallBar } from './WallBar'
import { useQueuedWords } from '../../lib/onPhone'

export const HISTORY_VIEW_KEY = 'lyftr_history_view'

// Cross-tab jump (workouts → programs): router.navigate, not push (push stacks a second copy on a
// tab mid-task); lib/tabStacks decides what the target tab's stack becomes.
const programHref = (id: number) => `/programs/${id}` as unknown as Href

type Entry = { row: HistoryRow; day: string; pending?: undefined } | { row?: undefined; day: string; pending: OutboxEntry }
type Item =
  | { key: string; kind: 'week'; monday: string; count: number | null }
  | { key: string; kind: 'entry'; entry: Entry }
  // The wide window: a week's workouts side by side, two to a line.
  | { key: string; kind: 'group'; week: HistoryWeek<Entry> }

const entryKey = (e: Entry) => (e.pending ? e.pending.client_id : String(e.row.id))

const Bar = memo(function Bar({ row, when, unit, width, bleed, dim, onOpen, onDeleted }: {
  row: HistoryRow; when: string; unit: string; width: number; bleed: number; dim: boolean
  onOpen: (id: number) => void; onDeleted: () => void
}) {
  return (
    <View style={{ opacity: dim ? 0.5 : 1 }}>
      <WallBar row={row} when={when} unit={unit} width={width} bleed={bleed} href={`/workouts/${row.id}`} onPress={() => onOpen(row.id)} onDeleted={onDeleted} />
    </View>
  )
})

// Train, History: every workout as a bar on the wall, under the week of its own day.
export function History() {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const words = useQueuedWords()
  const { accent } = useTheme()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const unit = weightShort(useDisplayUnit())
  const [width, setWidth] = useState(() => window.width - GUTTER * 2)

  const [searching, setSearching] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [calendar, setCalendar] = useState(false)

  // Confirmation toast on arrival from a finished/discarded session (the courier is the
  // one-shot useWorkoutOutcome store, set during teardown before we navigate here).
  const outcome = useWorkoutOutcome((s) => s.outcome)
  const clearOutcome = useWorkoutOutcome((s) => s.clear)
  const restoreSession = useWorkoutSession((s) => s.restoreSession)

  useEffect(() => { fetchSettings() }, [fetchSettings])
  // The view chosen last is the one the page opens in.
  useEffect(() => { void storage.get(HISTORY_VIEW_KEY).then((v) => { if (v === 'month') setCalendar(true) }, () => {}) }, [])
  const toggleCalendar = () => {
    setCalendar(!calendar)
    void storage.set(HISTORY_VIEW_KEY, calendar ? 'wall' : 'month').catch(() => {})
  }

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search.trim()), 250)
    return () => clearTimeout(id)
  }, [search])

  const fetcher = useCallback(
    (offset: number, limit: number) => readHistory(offset, limit, debouncedSearch || undefined),
    [debouncedSearch],
  )
  const {
    items: rows, loadMore, hasMore, loading, initialLoading, refreshing, reload,
    error: listError, retry: retryList,
  } = useServerInfiniteList<HistoryRow>({ fetcher, deps: [debouncedSearch] })

  // An upload that lands takes its bar away; the new workout belongs on the wall without a pull.
  const pendingEntries = usePendingUploads()
  const pendingCount = pendingEntries.length
  const lastPending = useRef(pendingCount)
  useEffect(() => {
    if (pendingCount < lastPending.current) reload()
    lastPending.current = pendingCount
  }, [pendingCount, reload])
  useEffect(() => {
    if (outcome?.kind === 'queued' && Platform.OS !== 'web') {
      AccessibilityInfo.announceForAccessibility(`${words.title}. ${words.description}`)
    }
  }, [outcome, words.title, words.description])
  const openWorkout = useStableCallback((id: number) => router.push(`/workouts/${id}`))
  const onDeleted = useStableCallback(() => { reload() })

  // The stack keeps this screen mounted under the detail screen: refetch on re-focus, skipping the first.
  const focusedOnce = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) { focusedOnce.current = true; return }
    reload()
  }, [reload]))
  useOnReceived(reload)

  // Which query the rows on screen answer. Keeping the previous results while a new search runs is
  // right until that search fails: then they are a different query's answer, and the error takes
  // their place.
  const [answeredQuery, setAnsweredQuery] = useState('')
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

  const today = todayStr()
  // Workouts not on the server yet stand in their own week; a search is about the server's.
  const items = useMemo<Item[]>(() => {
    const queued: Entry[] = debouncedSearch ? [] : pendingEntries.map((pending) => ({ pending, day: rowOfWorkout(pendingAsWorkout(pending)).day }))
    const saved: Entry[] = (queryAnswered ? rows : []).map((row) => ({ row, day: row.day }))
    const weeks = historyWeeks([...queued, ...saved].sort((a, b) => b.day.localeCompare(a.day)))
    return weeks.flatMap((week, i): Item[] => {
      // The oldest week read so far may go on in the next page: it says no number yet.
      const count = hasMore && i === weeks.length - 1 ? null : week.rows.length
      const head: Item = { key: `w${week.monday}`, kind: 'week', monday: week.monday, count }
      return wide
        ? [head, { key: `g${week.monday}`, kind: 'group', week }]
        : [head, ...week.rows.map((entry): Item => ({ key: entryKey(entry), kind: 'entry', entry }))]
    })
  }, [rows, queryAnswered, pendingEntries, debouncedSearch, hasMore, wide])

  const column = wide ? (width - 24) / 2 : width
  const draw = useCallback((entry: Entry) => entry.pending
    ? <PendingWorkoutRow entry={entry.pending} unit={unit} width={column} />
    : <Bar
        row={entry.row} unit={unit} width={column} bleed={wide ? 0 : GUTTER} dim={refreshing} onOpen={openWorkout} onDeleted={onDeleted}
        // Under the week's heading the day's name says enough.
        when={entry.row.day === today ? t('common.day.today') : formatDay(entry.row.day, 'weekdayLong')}
      />,
  [unit, column, wide, refreshing, openWorkout, onDeleted, today, t])

  const renderItem = useCallback(({ item }: { item: Item }) => {
    if (item.kind === 'entry') return draw(item.entry)
    if (item.kind === 'group') {
      return (
        <View className="flex-row flex-wrap" style={{ columnGap: 24 }}>
          {item.week.rows.map((e) => <View key={entryKey(e)} style={{ width: column }}>{draw(e)}</View>)}
        </View>
      )
    }
    const sunday = addDays(item.monday, 6)
    const year = otherYear(item.monday)
    const number = (day: string) => formatNumber(Number(day.slice(8)), { decimals: 0 })
    const range = sunday.slice(5, 7) === item.monday.slice(5, 7)
      ? t('history.weekInMonth', { month: formatDay(sunday, 'monthLong'), from: number(item.monday), to: number(sunday) })
      : t('history.week', { from: formatDay(item.monday, 'monthDayLong'), to: formatDay(sunday, 'monthDayLong') })
    return (
      <View className="mb-1 mt-4 flex-row items-baseline justify-between gap-3">
        <AppText variant="heading" className="min-w-0 shrink">{item.monday === weekStartOf(today) ? t('history.thisWeek') : [range, year].filter(Boolean).join(', ')}</AppText>
        {item.count === null ? null : <AppText variant="caption" color="secondary">{t('history.count', { count: item.count })}</AppText>}
      </View>
    )
  }, [draw, column, today, t])

  const outcomeToast = outcome ? (
    outcome.kind === 'queued' ? (
      <Toast
        variant="default"
        icon={Smartphone}
        title={words.title}
        description={words.description}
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


  const actions = (
    <View className="flex-row items-center gap-1">
      <IconButton icon={calendar ? List : Calendar} label={t(calendar ? 'history.wall' : 'history.calendar')} variant="ghost" size="md" onPress={toggleCalendar} />
      <IconButton
        icon={searching ? X : Search} label={t(searching ? 'history.closeSearch' : 'history.search')} variant="ghost" size="md"
        onPress={() => { setSearching(!searching); setSearch(''); setDebouncedSearch('') }}
      />
      <IconButton icon={Plus} label={t('workouts.list.logWorkout')} variant="ghost" size="md" onPress={() => router.push('/workouts/new')} />
    </View>
  )

  // Held back to here so a queued workout's toast shows even while the list is still loading.
  if (initialLoading) return <WorkoutsSkeleton>{outcomeToast}</WorkoutsSkeleton>

  // Nothing arrived, so there is no screen to draw around the failure. Not while a search is running:
  // taking the whole screen takes the field the query was typed into.
  if (listError && rows.length === 0 && !debouncedSearch) {
    return (
      <Screen>
        <View className="flex-1 gap-5 py-4">
          <TrainHeader part="history" />
          <PendingWorkouts />
          <ErrorState size="page" title={t('workouts.list.loadFailed')} message={listError} onRetry={retryList} retrying={loading} />
        </View>
        {outcomeToast}
      </Screen>
    )
  }

  const header = (
    <View className="gap-3 pt-4">
      <TrainHeader part="history" action={actions} />
      <EditNotices />
      {searching ? (
        <SearchField autoFocus value={search} onChangeText={setSearch} loading={refreshing} placeholder={t('workouts.list.searchPlaceholder')} />
      ) : null}
    </View>
  )

  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      {calendar && !searching ? <MonthView header={header} bottom={barInset} /> : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.key}
          renderItem={renderItem}
          style={edgeBleed.style}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + barInset }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={9}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPullRefresh} tintColor={accent} colors={[accent]} />}
          ListHeaderComponent={
            // Measured here, once, for every bar: a row does no layout of its own.
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>{header}</View>
          }
          ListEmptyComponent={
            loading ? undefined : listError ? (
              <ErrorState title={t('workouts.list.loadFailed')} message={listError} onRetry={retryList} retrying={loading} />
            ) : (
              <EmptyState
                icon={Dumbbell}
                pose={debouncedSearch ? 'mascotLens' : 'mascotPlate'}
                title={t(debouncedSearch ? 'workouts.list.empty.title' : 'workouts.list.empty.titleNone')}
                subtitle={debouncedSearch ? t('common.tryDifferentSearch') : t('workouts.list.empty.startOrLogHint')}
                action={debouncedSearch ? undefined : <Button title={t('workouts.start.title')} link={linkProps('/workouts/start', () => router.push('/workouts/start'))} />}
              />
            )
          }
          ListFooterComponent={
            listError && rows.length > 0 ? (
              <ErrorState title={t('workouts.list.loadFailed')} message={listError} onRetry={retryList} retrying={loading} />
            ) : hasMore && loading && rows.length > 0 ? (
              <View className="items-center py-3"><ActivityIndicator size="small" color={accent} /></View>
            ) : undefined
          }
        />
      )}
      {outcomeToast}
    </Screen>
  )
}
