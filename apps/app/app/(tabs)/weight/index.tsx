import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Platform, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { LinearGradient } from 'expo-linear-gradient'
import {
  daysAgoStr, displayWeight, entryDay, formatDate, formatNumber, isNotFound, latestWeighIn, mergePendingWeights, relativeDayLabel, todayStr, useTranslation,
  weightError, weightShort, weightTrend, type WeightLog, type WeightOutboxEntry,
} from '@lyftr/shared'
import { edgeBleed } from '../../../src/components/ui/ContentColumn'
import { AppText, Button, Screen, scrollBleed, SegmentedControl, Skeleton, Toast } from '../../../src/components/ui'
import { CloudOff } from '../../../src/components/ui/icons'
import { useRemoval, RemovableRow } from '../../../src/components/ui/RemovableRow'
import { NumberLine } from '../../../src/components/ui/NumberLine'
import { numberRule } from '../../../src/components/ui/numberRule'
import { ProgressHeader } from '../../../src/components/shell/TabHeader'
import { useTabBarInset } from '../../../src/components/shell/barLayout'
import { PendingLogRow } from '../../../src/components/uploads/PendingLogRow'
import { UnitAsk } from '../../../src/components/settings/UnitQuestion'
import { QuickWeighInSheet } from '../../../src/components/dashboard/QuickWeighInSheet'
import { WeightEntryRow } from '../../../src/components/weight/WeightEntryRow'
import { WeightHill } from '../../../src/components/weight/WeightHill'
import { WeightSkeleton } from '../../../src/components/weight/WeightSkeleton'
import { WeighInEditSheet } from '../../../src/components/weight/WeighInEditSheet'
import { WeighInAgain } from '../../../src/components/weight/WeighInAgain'
import { FirstWeighIn, SaidWeight, WeightNote, WeightTrio } from '../../../src/components/weight/WeightParts'
import { SCALE_SHORT, SCALE_TALL } from '../../../src/components/weight/scaleArt'
import { Sheet } from '../../../src/components/ui/Sheet'
import { useServerInfiniteList } from '../../../src/hooks/useServerInfiniteList'
import { useWeightEntry } from '../../../src/lib/useWeightEntry'
import { weekLine } from '../../../src/lib/weekLine'
import { useDisplayUnit, useUnitKnown } from '../../../src/lib/useUnitKnown'
import { useBreakpoint } from '../../../src/lib/useBreakpoint'
import { useWeighInSave } from '../../../src/lib/useWeighInSave'
import { client, useAuthStore, useServerStore, useSettingsStore } from '../../../src/lib/lyftr'
import { useTheme } from '../../../src/theme/useTheme'
import { useLogUploads } from '../../../src/lib/pendingUploads'
import { useQueuedWords } from '../../../src/lib/onPhone'
import { useOnNewDay } from '../../../src/lib/newDay'
import { openPro, useFree } from '../../../src/shop/free'
import { useOnReceived } from '../../../src/lib/received'

const RANGES = ['month', 'quarter', 'year', 'all'] as const
type Range = typeof RANGES[number]
const RANGE_DAYS: Record<Range, number | null> = { month: 30, quarter: 90, year: 365, all: null }
// The same as months, which the free limit is told in.
const RANGE_MONTHS: Record<Range, number | null> = { month: 1, quarter: 3, year: 12, all: null }
// The server's largest page of weigh-ins.
const SERIES_PAGE = 1000

// One row of the history: what the server holds, or a weigh-in saved on this phone that has not reached it.
type HistoryRow =
  | { kind: 'saved'; key: string; log: WeightLog }
  | { kind: 'pending'; key: string; entry: WeightOutboxEntry }


// How far the page fades out above the pinned button.
const FADE = 36

export default function Weight() {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const words = useQueuedWords()
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const known = useUnitKnown()
  // What is shown: '' while the unit is unknown. `unit` is what the number converts and saves in.
  const shown = useDisplayUnit()
  const wUnit = weightShort(shown)
  const { accent, colors } = useTheme()
  // Web from lg: the scale and the trend on the left, every weigh-in on the right.
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const { height: windowHeight, width } = useWindowDimensions()
  const [content, setContent] = useState({ height: 0, rows: 0 })
  const [dock, setDock] = useState(0)

  const fetcher = useCallback((offset: number, limit: number) => client.weightAPI.list({ offset, limit }), [])
  const { items, loadMore, hasMore, loading, initialLoading, reload, error: listError, retry: retryList } = useServerInfiniteList<WeightLog>({ fetcher })

  // Weigh-ins saved on this phone: first in the history, and a server row for the same day is
  // hidden while one waits to replace it. The trend stays the server's.
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  const logEntries = useLogUploads()
  const merged = useMemo(
    () => (userId == null ? { pending: [] as WeightOutboxEntry[], logs: items } : mergePendingWeights(items, logEntries, serverUrl, userId)),
    [items, logEntries, serverUrl, userId],
  )
  // A removed entry leaves the list at once; the reload that follows confirms it.
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set())
  const rows: HistoryRow[] = useMemo(
    () => [
      ...merged.pending.map((entry): HistoryRow => ({ kind: 'pending', key: entry.client_id, entry })),
      ...merged.logs.filter((log) => !removed.has(log.id)).map((log): HistoryRow => ({ kind: 'saved', key: String(log.id), log })),
    ],
    [merged, removed],
  )

  // The trend's own read: the range asked for and the six days before it, so its first average is
  // a week's too. `range` says which question the series answers: a failed read keeps the series
  // of the same range, and never shows another range's under this one.
  const { reaches } = useFree()
  const toPro = () => openPro('chart')
  const [picked, setRange] = useState<Range>('quarter')
  const range = reaches(RANGE_MONTHS[picked]) ? picked : 'month'
  const [series, setSeries] = useState<{ range: Range; logs: WeightLog[] } | null>(null)
  const [seriesFailed, setSeriesFailed] = useState(false)
  const request = useRef(0)
  const refetch = useCallback(async () => {
    const id = ++request.current
    const days = RANGE_DAYS[range]
    const from = days == null ? undefined : daysAgoStr(days + 6)
    const logs: WeightLog[] = []
    try {
      for (;;) {
        const page = await client.weightAPI.list({ from, limit: SERIES_PAGE, offset: logs.length })
        if (id !== request.current) return
        if (!Array.isArray(page)) throw new Error('unreadable')
        logs.push(...page)
        if (page.length < SERIES_PAGE) break
      }
      setSeries({ range, logs })
      setSeriesFailed(false)
    } catch {
      if (id === request.current) setSeriesFailed(true)
    }
  }, [range])
  useEffect(() => {
    void refetch()
    return () => { request.current += 1 }
  }, [refetch])
  useEffect(() => { fetchSettings() }, [fetchSettings])

  const refreshAll = useCallback(() => Promise.all([reload(), refetch()]), [reload, refetch])
  const removal = useRemoval(useCallback((id: number) => {
    setRemoved((prev) => new Set(prev).add(id))
    void refreshAll()
  }, [refreshAll]))
  const retryAll = () => {
    retryList()
    void refetch()
  }

  // An upload landing (or a delete) changes what the server holds: read it again.
  const lastPending = useRef(merged.pending.length)
  useEffect(() => {
    if (merged.pending.length < lastPending.current) void refreshAll()
    lastPending.current = merged.pending.length
  }, [merged.pending.length, refreshAll])

  const [pulling, setPulling] = useState(false)
  const onPullRefresh = useCallback(async () => {
    setPulling(true)
    await refreshAll()
    setPulling(false)
  }, [refreshAll])

  // The list is kept mounted under other screens: read again on the way back, not on the first look.
  const focusedOnce = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) { focusedOnce.current = true; return }
    refreshAll()
  }, [refreshAll]))
  useOnReceived(refreshAll)
  useOnNewDay(refreshAll)

  // What was last weighed: what waits on this phone comes before what the server holds.
  const pending = merged.pending.some((e) => e.state === 'pending')
  const latest = latestWeighIn(merged.pending, merged.logs.find((log) => !removed.has(log.id)))
  const today = latest && entryDay(latest) === todayStr() ? latest : undefined
  const recent = useMemo(() => rows.slice(0, 10).map((r) => (r.kind === 'saved' ? r.log.weight : r.entry.payload.weight)), [rows])

  // The number on the page starts at the last one, and stays as nudged.
  const weight = useWeightEntry(unit)
  const { fill, offer, settle } = weight
  useEffect(() => { if (latest) offer(latest.weight) }, [latest?.id, latest?.weight, offer]) // eslint-disable-line react-hooks/exhaustive-deps

  const [rejected, setRejected] = useState<number | null>(null)
  const [sheet, setSheet] = useState<{ typing: boolean } | null>(null)
  const [editing, setEditing] = useState<WeightLog | null>(null)
  const [gone, setGone] = useState<WeightLog | null>(null)
  // A link to one weigh-in (/weight/7) opens its sheet over the list. One that did not come says so
  // on the page, and can be asked for again unless it is gone.
  const { entry: linked } = useLocalSearchParams<{ entry?: string }>()
  const [missed, setMissed] = useState<{ id: string; gone: boolean } | null>(null)
  const openLinked = useCallback((id: string) => {
    setMissed(null)
    const entryId = /^\d+$/.test(id) ? Number(id) : NaN
    if (!Number.isSafeInteger(entryId) || entryId <= 0) {
      setMissed({ id, gone: true })
      return
    }
    client.weightAPI.get(entryId)
      .then(setEditing)
      .catch((err) => setMissed({ id, gone: isNotFound(err) }))
  }, [])
  useEffect(() => {
    if (!linked) return
    openLinked(linked)
    router.setParams({ entry: undefined })
  }, [linked, openLinked])
  const [queuedToast, setQueuedToast] = useState(false)
  // Edit and retry: a refused weigh-in is put right on the page's own number and sent again for its
  // own day, in its place. Leaving the page or deleting the entry ends it, and so does Cancel.
  const [refused, setRefused] = useState<WeightOutboxEntry | null>(null)
  const cancelRetry = useCallback(() => {
    setRefused(null)
    setRejected(null)
    if (latest) fill(latest.weight)
  }, [latest, fill])
  useFocusEffect(useCallback(() => () => setRefused(null), []))
  const stillRefused = !refused || merged.pending.some((e) => e.client_id === refused.client_id)
  useEffect(() => { if (!stillRefused) cancelRetry() }, [stillRefused, cancelRetry])
  const listRef = useRef<FlatList<HistoryRow>>(null)
  const scrollRef = useRef<ScrollViewInstance>(null)

  // Every way the page saves a weigh-in: the Log button, Edit and retry, and Undo of a removal
  // (the one with a time of its own).
  const log = useWeighInSave({
    onDone: (saved, draft) => {
      if (!saved) setQueuedToast(true)
      if (!draft.at) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
        settle()
        setRefused(null)
      }
      refreshAll()
    },
    failed: t('weight.log.failed'),
  })

  const press = () => {
    if (log.busy) return
    const w = parseFloat(weight.text)
    if (weightError(w, unit)) { setRejected(w); return }
    setRejected(null)
    void log.add({ day: todayStr(), lbs: weight.toLbs() }, today)
  }
  // A removed weigh-in goes back as it was, at its own day and time. Its turn comes after a save or
  // a question already under way: the Undo press is not lost, and it looks at the day they leave.
  const [putBack, setPutBack] = useState<WeightLog[]>([])
  const undo = (entry: WeightLog) => setPutBack((waiting) => [...waiting, entry])
  useEffect(() => {
    const [entry, ...rest] = putBack
    if (!entry || log.busy || log.question) return
    setPutBack(rest)
    void log.add({ day: entryDay(entry), lbs: entry.weight, notes: entry.notes, at: entry.logged_at }, today)
  }, [putBack, log.busy, log.question]) // eslint-disable-line react-hooks/exhaustive-deps

  const editPending = (e: WeightOutboxEntry) => {
    fill(e.payload.weight)
    setRefused(e)
    listRef.current?.scrollToOffset({ offset: 0, animated: true })
    scrollRef.current?.scrollTo({ y: 0, animated: true })
  }
  const sendAgain = () => {
    if (!refused || log.busy) return
    const w = parseFloat(weight.text)
    if (weightError(w, unit)) { setRejected(w); return }
    setRejected(null)
    const { logged_on: day, notes } = refused.payload
    void log.add({ day, lbs: weight.toLbs(), notes: typeof notes === 'string' ? notes : '', replaces: refused.client_id }, today)
  }

  // A tall window can hold the first page whole, so nothing scrolls and onScroll never fires;
  // keep paging until the content passes the window or the rows run out. The height only
  // counts once it was measured with the rows now held, else a stale one pages needlessly.
  useEffect(() => {
    if (wide && content.rows === items.length && items.length > 0 && content.height <= windowHeight && hasMore && !loading && !listError) loadMore()
  }, [wide, content, items.length, windowHeight, hasMore, loading, listError, loadMore])

  const days = RANGE_DAYS[range]
  const logs = series?.range === range ? series.logs : null
  const points = useMemo(() => {
    const all = weightTrend(logs ?? [])
    return days == null ? all : all.filter((p) => p.day >= daysAgoStr(days))
  }, [logs, days])
  const inRange = useMemo(() => (logs ?? []).filter((l) => days == null || entryDay(l) >= daysAgoStr(days)).map((l) => l.weight), [logs, days])

  if (initialLoading) return <WeightSkeleton wide={wide} />

  const failed = seriesFailed || listError != null
  const empty = rows.length === 0 && !failed
  // Nothing came and nothing waits here: there is no number to stand the scale on.
  const lost = failed && !latest && !refused
  const week = weekLine(logs ?? [], shown, t)
  const loggable = known && parseFloat(weight.text) > 0 && !log.busy
  const error = rejected != null ? weightError(rejected, unit) : log.question ? '' : log.error
  const number = formatNumber(parseFloat(weight.text) || 0, { fixed: true })

  const logButton = refused ? (
    <View className="gap-1">
      <Button size="pill" title={t('outbox.editAndRetry')} onPress={sendAgain} loading={log.busy} disabled={!loggable} />
      <View className="rounded-full bg-surface-raised">
        <Button variant="ghost" title={t('common.cancel')} onPress={cancelRetry} />
      </View>
    </View>
  ) : lost && !known ? null : lost || empty || !known ? (
    <Button size="pill" title={t('weight.page.enter')} onPress={() => setSheet({ typing: true })} />
  ) : today ? (
    // Quiet, on a ground of its own: the rows scroll under it.
    <View className="rounded-full bg-surface-raised">
      <Button size="pill" variant="secondary" title={t('weight.page.again')} onPress={() => setSheet({ typing: false })} />
    </View>
  ) : (
    <Button size="pill" title={log.busy ? t('weight.log.submitting') : t('weight.page.log', { weight: number, unit: wUnit })} onPress={press} loading={log.busy} disabled={!loggable} />
  )

  const short = windowHeight < 700
  const narrow = width < 360
  const rule = numberRule('bodyweight', { unit, recent })
  const top = (
    <View className="gap-1">
      {lost ? null : empty ? <FirstWeighIn short={short} /> : today && !refused ? (
        <SaidWeight
          log={today}
          unit={shown}
          onPress={today.id < 0 ? undefined : () => setEditing(today)}
        />
      ) : (
        <View className="-mx-5 pt-3 lg:mx-auto lg:w-full lg:max-w-sm">
          <NumberLine
            rule={rule}
            value={weight.text}
            onChange={(next) => { setRejected(null); log.reset(); weight.type(next) }}
            name={t('common.weightName')}
            unit={wUnit}
            locked={!known}
            onType={() => setSheet({ typing: true })}
            size={short ? 31 : 39}
            window={short ? SCALE_SHORT : SCALE_TALL}
          />
          {latest && known ? (
            <AppText variant="caption" className="text-center">
              {parseFloat(weight.text) === displayWeight(latest.weight, unit)
                ? t('weight.page.lastSame', { day: relativeDayLabel(entryDay(latest)) })
                : t('weight.page.last', { day: relativeDayLabel(entryDay(latest)), weight: formatNumber(displayWeight(latest.weight, unit), { fixed: true }) })}
            </AppText>
          ) : null}
        </View>
      )}
      {error ? <AppText variant="bodySemibold" color="error" accessibilityRole="alert" className="text-center">{error}</AppText> : null}
      {wide ? <View className="mx-auto w-full max-w-sm pt-2">{logButton}</View> : null}
    </View>
  )

  const missing = missed ? (
    <WeightNote
      title={t('weight.detail.loadFailed')}
      text={t(missed.gone ? 'weight.detail.gone' : 'weight.detail.failedSub')}
      action={missed.gone ? undefined : { label: t('common.tryAgain'), onPress: () => openLinked(missed.id) }}
    />
  ) : null
  const figures = empty ? <View>{missing}{top}</View> : (
    <View>
      {missing}
      {top}
      {pending ? <WeightNote icon={CloudOff} title={words.weighIn} text={words.weighInSub} /> : null}
      {failed ? <WeightNote title={t('weight.page.missing')} text={lost && !known ? undefined : t('weight.page.missingSub')} action={{ label: t('common.tryAgain'), onPress: retryAll }} /> : null}
      {week ? (
        <View className="mt-4 items-center">
          <AppText variant="subheading" role={undefined} className="text-center text-[18px] leading-[24px]">{week}</AppText>
          <AppText variant="caption" className="text-center">{t('weight.page.averageNote')}</AppText>
        </View>
      ) : null}
      {logs == null && !failed ? <Skeleton height={168} radius={20} className="mt-4" /> : points.length >= 2 && known ? (
        <View className="-mx-5 mt-4 lg:mx-0 lg:overflow-hidden lg:rounded-3xl">
          <WeightHill points={points} unit={shown} />
        </View>
      ) : rows.length === 1 ? (
        <AppText variant="body" color="secondary" className="mt-4">{t('weight.page.second')}</AppText>
      ) : null}
      {rows.length > 1 ? (
        <View className="mt-3 gap-3">
          <SegmentedControl options={RANGES.map((value) => ({ value, label: value === 'quarter' && narrow ? t('weight.page.quarterShort') : t(`weight.page.range.${value}`), pro: !reaches(RANGE_MONTHS[value]) }))} value={range} onChange={setRange} onPro={toPro} />
          {known && inRange.length > 1 ? <WeightTrio values={inRange} unit={shown} /> : null}
        </View>
      ) : null}
    </View>
  )

  const heading = rows.length > 0 ? <AppText variant="heading" className="mb-1 mt-5">{t('weight.page.every')}</AppText> : null

  const renderRow = (row: HistoryRow, closeUp = false) => (row.kind === 'pending' ? (
    <PendingLogRow entry={row.entry} onEdit={(e) => editPending(e as WeightOutboxEntry)} />
  ) : (
    <RemovableRow leaving={row.log.id === removal.leaving} closeUp={closeUp}>
      <WeightEntryRow item={row.log} unit={shown} onPress={() => setEditing(row.log)} />
    </RemovableRow>
  ))

  const overlays = (
    <>
      <QuickWeighInSheet
        open={sheet != null}
        lastValue={latest ? displayWeight(latest.weight, unit) : null}
        lastLog={latest ?? null}
        recent={recent}
        startTyping={sheet?.typing}
        onClose={() => setSheet(null)}
        onSuccess={() => { void refreshAll() }}
        onQueued={() => setQueuedToast(true)}
      />
      <Sheet open={log.question != null} onClose={log.reset} labelledBy="weigh-again" width="sm">
        {log.question ? (
          <WeighInAgain
            titleId="weigh-again"
            first={log.question.first}
            unit={unit}
            busy={log.busy}
            error={log.error}
            onReplace={log.confirm}
            onKeep={log.reset}
          />
        ) : null}
      </Sheet>
      <WeighInEditSheet
        log={editing}
        recent={recent}
        onClose={() => setEditing(null)}
        onSaved={() => { void refreshAll() }}
        onRemoved={(entry) => { setGone(entry); removal.begin(entry.id) }}
      />
      {gone ? (
        <Toast
          key={gone.id}
          className={wide ? '' : 'bottom-[84px]'}
          title={t('weight.page.removed', { weight: formatNumber(displayWeight(gone.weight, unit), { fixed: true }), unit: wUnit })}
          description={formatDate(new Date(gone.logged_at), 'monthDayTime')}
          action={{ label: t('weight.page.undo'), onPress: () => undo(gone) }}
          onDismiss={() => setGone(null)}
        />
      ) : null}
      {queuedToast ? (
        <Toast className={wide ? '' : 'bottom-[84px]'} icon={CloudOff} title={words.title} description={words.description} onDismiss={() => setQueuedToast(false)} />
      ) : null}
      <UnitAsk quiet={seriesFailed || listError != null} />
    </>
  )

  const header = <ProgressHeader part="body" />

  if (wide) {
    const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
      if (contentOffset.y + layoutMeasurement.height >= contentSize.height - layoutMeasurement.height / 2) loadMore()
    }
    return (
      <Screen maxWidth="wide">
        <ScrollView
          ref={scrollRef}
          style={scrollBleed}
          showsVerticalScrollIndicator={false}
          onScroll={onScroll}
          onContentSizeChange={(_, height) => setContent({ height, rows: items.length })}
          scrollEventThrottle={100}
          contentContainerStyle={{ paddingBottom: 32 + barInset }}
        >
          <View className="gap-4 py-4">
            {header}
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">{figures}</View>
              <View className="min-w-0 flex-1">
                {heading}
                {rows.map((row) => <View key={row.key}>{renderRow(row, true)}</View>)}
              </View>
            </View>
          </View>
        </ScrollView>
        {overlays}
      </Screen>
    )
  }

  return (
    <Screen>
      <FlatList
        ref={listRef}
        // The hill runs to the screen's edges, which a native scroller would cut off.
        style={edgeBleed.style}
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => renderRow(item)}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: dock + 16 }}
        ListHeaderComponent={<View className="gap-2 pt-4">{header}{figures}{heading}</View>}
        ListFooterComponent={hasMore && rows.length > 0 ? <Skeleton height={48} radius={12} className="mt-2" /> : undefined}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPullRefresh} tintColor={accent} colors={[accent]} />}
      />
      {/* Pinned above the tab bar, where the thumb is; the page fades out under it. */}
      <View
        onLayout={(e) => setDock(e.nativeEvent.layout.height)}
        testID="weight-dock"
        className="absolute bottom-0 left-0 right-0 px-5 pt-5"
        style={{ paddingBottom: barInset + 8, pointerEvents: 'box-none' }}
      >
        {/* Down to the screen's edge: no page text shows between the button and the bar. */}
        <LinearGradient pointerEvents="none" colors={[`${colors.base}00`, colors.base]} locations={[0, dock > FADE ? FADE / dock : 0.3]} style={StyleSheet.absoluteFill} />
        {logButton}
      </View>
      {overlays}
    </Screen>
  )
}
