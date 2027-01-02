import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { router, usePathname, type Href } from 'expo-router'
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { useStableCallback } from '../../hooks/useStableCallback'
import { Dumbbell, Plus, X } from '../ui/icons'
import {
  activeFilterCount, emptyFilters, exerciseBrowseParams, exerciseCatalogEmpty, exerciseNameFromQuery, exerciseNameMatchesQuery, setFilter,
  EXERCISE_PAGE_SIZE, EXERCISE_SEARCH_DEBOUNCE_MS, sentenceCase, useTranslation, type Exercise, type FilterValues,
} from '@lyftr/shared'
import { ActiveFilters, AppText, BackButton, Button, EmptyState, ErrorState, FilterButton, SearchField } from '../ui'
import { interactive } from '../ui/interaction'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { useCover } from '../mascot/covered'
import { Sky } from '../ui/Sky'
import { client, useAuthStore, useServerInfo } from '../../lib/lyftr'
import { requestExerciseCreate } from '../../lib/exerciseCreateRequests'
import { useServerInfiniteList } from '../../hooks/useServerInfiniteList'
import { useSentLimits } from '../../shop'
import { openPro } from '../../shop/free'
import { useExerciseGate } from '../../shop/useRoutineGate'
import { MAX_CUSTOM_EXERCISES, useMyExercises } from '../../hooks/useMyExercises'
import { useTheme } from '../../theme/useTheme'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { ExerciseFilterSheet } from '../exercises/ExerciseFilterSheet'
import { ExerciseRow, type Pick } from '../exercises/ExerciseRow'
import { PartChips } from '../exercises/PartChips'
import { useDone, usePlates } from '../exercises/useDone'
import { browseGroups, offeredParts, partFilter, partOf } from '../exercises/words'
import { ExerciseGroupHeading } from './ExerciseGroupHeading'
import { MyExercisesRetry } from './MyExercisesRetry'
import { HowToSheet } from './HowToSheet'

// What a picker held when its "Create" was opened. The picker is gone by then, so one opened again from
// the same place within a few minutes takes it up; an exercise made in between ends it, and so does
// signing out.
let leftOff: { from: string; at: number; query: string; filters: FilterValues; ticked: Exercise[] } | null = null
const LEFT_OFF_MS = 5 * 60_000
let unwatch = () => {}
function leave(what: typeof leftOff) {
  unwatch()
  leftOff = what
  unwatch = what ? useAuthStore.subscribe((now, before) => { if (!now.isAuthenticated || now.user?.id !== before.user?.id) leave(null) }) : () => {}
}

interface Props {
  selectedIds: number[]
  onSelect: (exercise: Exercise) => void
  onClose: () => void
  /** Header text; the merge flow names its own. */
  title?: string
  /** Says what the pick is for, under the title (the merge picker: which one stays). */
  subtitle?: string
  /** Offer "Create <query>" (and the caller's own exercises). Off for the merge target picker. */
  allowCreate?: boolean
  /** Opens on this muscle's exercises only, with a chip that lifts it. */
  muscle?: string
  /** The day or workout it picks for, where the page or the title does not tell two apart. */
  place?: string
  /** What How to's foot button says: what a pick from it does. */
  howToAction?: string
  /** A workout is running: with the free own exercises used up this says so, and does not lead away to Pro. */
  duringWorkout?: boolean
  /** Given where several can be added at once: each row gets a round button, and one at the foot adds them. */
  onSelectMany?: (exercises: Exercise[]) => void
}


// A module-level component: an inline one is a new type every render, so React rebuilt every
// separator on each keystroke.
const RowSeparator = memo(function RowSeparator() {
  return <View className="ml-[68px] h-px bg-surface-border/60" />
})

// Port of web/components/ExercisePicker.tsx as a full-screen RN Modal (the web
// portals a fixed overlay; the caller conditionally mounts us the same way, so
// search state resets per open — a routed screen can't hand the picked Exercise
// back to the form without a store detour, hence Modal).

// "Create <query>": first row of the list, so it is one tap away with results on screen or none.
const CreateRow = memo(function CreateRow({ name, onPress, full }: { name: string; onPress: () => void; full?: number }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  if (full) return <AppText variant="caption" color="secondary" accessibilityLiveRegion="polite" className="mb-2 px-1 py-2">{t('exercises.custom.freeUsed', { count: full })}</AppText>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('exercises.custom.createRowLabel', { name })}
      onPress={onPress}
      style={{ minHeight: 64 }}
      className={`mb-2 flex-row items-center gap-3 rounded-xl border-[1.5px] border-dashed border-accent bg-brand-500/10 px-3 py-3 active:opacity-70 ${interactive('hover:bg-brand-500/15')}`}
    >
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-brand-500/15">
        <Plus size={20} color={accent} strokeWidth={2.4} />
      </View>
      <View className="flex-1">
        <AppText variant="subheading" numberOfLines={2}>{t('exercises.custom.createRow', { name })}</AppText>
        <AppText variant="caption" color="muted">{t('exercises.custom.createRowHint')}</AppText>
      </View>
    </Pressable>
  )
})

const MUSCLE = 'muscle'

// The Create row rides in the list's data so it can sit after the exact match, wherever paging is.
const CREATE_ITEM = { createRow: true } as const
type ListItem = Exercise | typeof CREATE_ITEM
const CREATE_KEY = 'create'
const itemKey = (e: ListItem) => ('createRow' in e ? CREATE_KEY : String(e.id))

export function ExercisePicker({ selectedIds, onSelect, onClose, title, subtitle, allowCreate = true, muscle, howToAction, onSelectMany, place, duringWorkout }: Props) {
  useCover(true)
  const select = useStableCallback(onSelect)
  const selectMany = useStableCallback((list: Exercise[]) => onSelectMany?.(list))
  // How to over the list; the list and the search stay as they were behind it.
  const [looking, setLooking] = useState<Exercise | null>(null)
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const path = usePathname()
  const from = [path, title, muscle, place].join('|')
  const [held] = useState(() => (leftOff?.from === from && Date.now() - leftOff.at < LEFT_OFF_MS ? leftOff : null))
  useEffect(() => { leave(null) }, [])
  const [query, setQuery] = useState(held?.query ?? '')
  const [debouncedQuery, setDebouncedQuery] = useState(query)
  // The same filters as Train's exercises; a swap opens on the muscle it is for.
  const [filters, setFilters] = useState<FilterValues>(() => held?.filters ?? ({ ...emptyFilters(browseGroups({ includeMine: true })), muscle: muscle ?? null }))
  const { muscle: only, equipment, show } = filters
  const [sheetOpen, setSheetOpen] = useState(false)
  const change = (key: string, value: string | null) => setFilters((f) => setFilter(f, key, value))
  const info = useServerInfo()
  const yoursOn = !!info?.exercise_yours
  const [tab, setTab] = useState<'yours' | 'all'>('yours')
  const plates = usePlates()
  const doneOf = useDone()
  // Taken several at a time, in the order ticked.
  const [ticked, setTicked] = useState<Exercise[]>(() => (held?.ticked ?? []).filter((e) => !selectedIds.includes(e.id)))
  const tick = useStableCallback((e: Exercise) => setTicked((list) => (list.some((x) => x.id === e.id) ? list.filter((x) => x.id !== e.id) : [...list, e])))
  // With some ticked a tap on a row is one more of them; with none it is the pick, at once.
  const several = ticked.length > 0
  const pick = useStableCallback((e: Exercise) => (several ? tick(e) : select(e)))

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), EXERCISE_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // Narrowed by words or filters, yours come first from all you have done; else they are a list of
  // their own, the first one shown.
  const filtered = !!(debouncedQuery || only || equipment)
  const mineOn = show === 'mine'
  const yoursView = yoursOn && tab === 'yours' && !filtered && !mineOn
  const params = exerciseBrowseParams({ query: debouncedQuery, muscle: only, equipment })

  // Every page comes from the server's copy of open-exercise-db. The client
  // used to cache the whole unfiltered catalog on first open and slice it locally;
  // that made each install a copy of a database it does not own, and on a phone it
  // is the difference between one 50-row response and ~873 rows of JSON.
  const fetcher = useCallback(
    (offset: number, limit: number) =>
      client.exerciseAPI
        .list({ ...params, ...(mineOn ? { mine: true } : {}), ...(yoursView ? { yours: true } : {}), page: offset / limit + 1 })
        .then((data) => {
          // Nothing of yours yet: the whole list, rather than an empty page.
          if (yoursView && offset === 0 && !data?.length) setTab('all')
          return data ?? []
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [debouncedQuery, only, equipment, mineOn, yoursView]
  )

  const {
    items: exercises, loadMore, hasMore, loading, initialLoading, error: listError, retry: retryList, reload,
  } = useServerInfiniteList<Exercise>({
    fetcher,
    pageSize: EXERCISE_PAGE_SIZE,
    deps: [debouncedQuery, only, equipment, mineOn, yoursView],
  })

  const available = exercises.filter((e) => !selectedIds.includes(e.id))

  // All of yours, as the server caps them (stores.MaxCustomExercises): the merge target is picked
  // from this list, and one past a cut would be reachable only by searching for it.
  const mine = useMyExercises(params, MAX_CUSTOM_EXERCISES, filtered && yoursOn ? 'yours' : 'mine')
  // Your own exercises are listed even where Create is not offered: merging one duplicate of
  // yours into another is the commonest merge there is.
  const myRows = useMemo(
    () => (mine.supported && !yoursView && !mineOn ? mine.items.filter((e) => !selectedIds.includes(e.id)) : []),
    [mine.supported, mine.items, selectedIds, yoursView, mineOn],
  )
  const typed = query.trim()
  const showCreate = allowCreate && mine.supported && [...typed].length >= 2
  const createName = exerciseNameFromQuery(typed)
  // Where Create goes: the server ranks an exact name first (tier 0), so the exact rows lead
  // their group. Create follows them; with none it heads the list. Judged only against the rows
  // fetched for the query now typed, so it does not jump while a new search is in flight.
  const settled = debouncedQuery.trim() === typed
  const isExact = (e: Exercise) => exerciseNameMatchesQuery(e.name, typed)
  const leadingExact = (rows: Exercise[]) => { let n = 0; while (n < rows.length && isExact(rows[n])) n++; return n }
  const mineExact = showCreate && settled ? leadingExact(myRows) : 0
  const catalogExact = showCreate && settled && mineExact === 0 ? leadingExact(available) : 0
  const createInHeader = showCreate && mineExact === 0 && catalogExact === 0
  // The create page lives in the tab the picker was opened from, so Back stays in that stack.
  const base = path.startsWith('/programs') ? '/programs' : '/workouts'
  // The picker is an RN Modal and must be gone before the route changes, or the page would open
  // underneath it. What the caller does with the created exercise is parked with the request
  // and run by the page on save, exactly as for a pick.
  const gate = useExerciseGate()
  const [full, setFull] = useState(false)
  const freeOnes = useSentLimits().exercises
  const openCreate = useCallback(() => gate(() => {
    const request = requestExerciseCreate((made) => {
      leave(null)
      if (ticked.length) selectMany([...ticked, made])
      else select(made)
    })
    leave({ from, at: Date.now(), query, filters, ticked })
    onClose()
    router.push({ pathname: `${base}/exercise/new`, params: { name: createName, request } } as unknown as Href)
  }, () => {
    if (duringWorkout) { setFull(true); return }
    leave({ from, at: Date.now(), query, filters, ticked })
    onClose()
    openPro('exercises')
  }), [gate, duringWorkout, select, selectMany, onClose, base, createName, from, query, filters, ticked])
  const createRow = useMemo(() => showCreate ? <CreateRow name={createName} onPress={openCreate} full={full ? freeOnes : undefined} /> : null, [showCreate, createName, openCreate, full, freeOnes])
  // Yours that are listed above are not listed again.
  const rest = useMemo(() => (myRows.length ? available.filter((e) => !myRows.some((m) => m.id === e.id)) : available), [available, myRows])
  const listData = useMemo<ListItem[]>(
    () => catalogExact > 0 ? [...rest.slice(0, catalogExact), CREATE_ITEM, ...rest.slice(catalogExact)] : rest,
    [rest, catalogExact],
  )
  const row = useCallback(
    (e: Exercise) => {
      const at: Pick = { onPick: pick, onLook: setLooking, ...(onSelectMany && { onTick: tick, ticked: ticked.some((x) => x.id === e.id) }) }
      return <ExerciseRow exercise={e} done={doneOf(e)} plates={plates} pick={at} />
    },
    [pick, tick, ticked, onSelectMany, doneOf, plates],
  )
  const renderRow = useCallback(
    ({ item }: { item: ListItem }) => 'createRow' in item ? createRow : row(item),
    [row, createRow],
  )
  // From lg on web a centred panel over the dimmed app, like gym mode (GymFrame.web), rather
  // than a phone screen stretched across the desktop and over the sidebar.
  const setMuscle = (m: string | null) => change(MUSCLE, m)
  const groups = browseGroups({ includeMine: mine.supported })
  const parts = offeredParts(yoursOn)
  const part = partOf(only)
  const wholePart = part ? partFilter(part) : null
  const { lg } = useBreakpoint()
  const panel = Platform.OS === 'web' && lg

  return (
    // Web fades at every width: sliding, the safe area was measured below the window and left the list no room.
    // Android: the modal's window covers both system bars, so the page paints them; without it they stay grey.
    <Modal visible transparent={panel} statusBarTranslucent navigationBarTranslucent animationType={Platform.OS === 'web' ? 'fade' : 'slide'} onRequestClose={onClose}>
      <View className={panel ? 'flex-1 items-center justify-center bg-black/60 p-6' : 'flex-1'}>
      <View className={panel ? 'h-full max-h-[56rem] w-full max-w-2xl overflow-hidden rounded-2xl border border-surface-border bg-surface-base shadow-2xl' : 'flex-1'}>
      {/* A Modal renders in its own native view hierarchy outside the app's
          SafeAreaProvider, so SafeAreaView's top inset resolves to 0 there and the
          header rides up under the status bar/notch. Nest a provider inside the modal
          so insets are re-measured for its window (the documented RN fix). */}
      <SafeAreaProvider>
      <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']}>
        <Sky page />
        {/* The keyboard takes its room from the list: never over it, nor over the button under it. */}
        <KeyboardAvoid fullBleed>
        <View className="flex-row items-center gap-2 pl-5 pr-3 pt-2">
          <BackButton label={t('exercises.picker.close')} onPress={onClose} />
          <View className="flex-1">
            {/* A caller's title carries a name ("Merge “…” into"), so it wraps rather than running off. */}
            <AppText variant="title" headingLevel={2} numberOfLines={2}>{title ?? t('exercises.picker.title')}</AppText>
            {subtitle ? <AppText variant="caption" color="muted">{subtitle}</AppText> : null}
          </View>
        </View>
        <View className="px-5 pb-2 pt-2">
          <SearchField value={query} onChangeText={setQuery} placeholder={t('exercises.picker.search')} accessibilityLabel={t('exercises.picker.search')} trailing={<FilterButton bare active={activeFilterCount(groups, filters)} onPress={() => setSheetOpen(true)} />} />
        </View>
        <PartChips yoursOn={yoursOn} yoursView={yoursView} muscle={only} parts={parts} onTab={(next) => { setTab(next); setMuscle(null) }} onPart={setMuscle} />
        {/* A muscle narrower than a whole part has no chip in the row: its own, to lift it. */}
        {only && only !== wholePart ? (
          <Pressable
            testID="exercise-picker-muscle"
            onPress={() => setMuscle(null)}
            accessibilityRole="button"
            accessibilityLabel={`${muscleChipLabel(only)}. ${t('exercises.picker.allMuscles')}`}
            className="mb-2 ml-5 min-h-11 flex-row items-center gap-2 self-start rounded-full border border-surface-border bg-surface-muted px-4 active:opacity-70"
          >
            <AppText variant="bodySemibold">{sentenceCase(muscleChipLabel(only))}</AppText>
            <X size={16} color={colors.txMuted} />
          </Pressable>
        ) : null}
        {equipment || show ? (
          <View className="pb-2">
            <ActiveFilters groups={groups} values={{ ...filters, muscle: null }} onRemove={(key) => change(key, null)} />
          </View>
        ) : null}

        {/* List */}
        {initialLoading ? (
          <View className="flex-row items-center justify-center gap-2 py-16">
            <ActivityIndicator color={accent} />
            <AppText variant="body" color="muted">{t('exercises.picker.loading')}</AppText>
          </View>
        ) : (
          <FlatList
            data={listData}
            keyExtractor={itemKey}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}
            // Inset hairline between rows (native list idiom): starts past the leading
            // media so the thumbnails read as a column, not boxed cells.
            ItemSeparatorComponent={RowSeparator}
            renderItem={renderRow}
            ListHeaderComponent={
              showCreate || myRows.length > 0 || mine.failed ? (
                <View>
                  {showCreate && available.length === 0 && myRows.length === 0 && !mine.failed && !listError ? (
                    <AppText variant="caption" color="muted" className="mb-2 px-1">{t('exercises.picker.noMatch', { query: typed })}</AppText>
                  ) : null}
                  {createInHeader ? createRow : null}
                  {mine.failed ? <MyExercisesRetry onRetry={mine.reload} /> : null}
                  {myRows.length > 0 ? (
                    <View>
                      <ExerciseGroupHeading>{t('exercises.custom.yours')}</ExerciseGroupHeading>
                      {myRows.map((e, i) => (
                        <View key={e.id}>
                          {i > 0 ? <RowSeparator /> : null}
                          {row(e)}
                          {i === mineExact - 1 ? <><RowSeparator />{createRow}</> : null}
                        </View>
                      ))}
                      {rest.length > 0 ? (
                        <ExerciseGroupHeading>{t('exercises.custom.catalog')}</ExerciseGroupHeading>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : undefined
            }
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            ListEmptyComponent={
              // "No exercises found" is only true if we heard back. On a failed fetch
              // it reads as an empty catalogue rather than a connection that dropped.
              listError ? (
                <ErrorState title={t('exercises.picker.loadFailed')} message={listError} onRetry={retryList} />
              ) : myRows.length > 0 || showCreate ? undefined : exerciseCatalogEmpty(debouncedQuery, { items: exercises, hasMore, error: listError }) ? (
                <EmptyState
                  compact
                  icon={Dumbbell}
                  title={t('exercises.picker.catalogEmpty.title')}
                  subtitle={t('exercises.picker.catalogEmpty.body')}
                  action={
                    <Button
                      variant="secondary"
                      title={loading ? t('common.retrying') : t('common.tryAgain')}
                      onPress={() => { void reload() }}
                      loading={loading}
                    />
                  }
                />
              ) : (
                <View className="items-center py-16">
                  <AppText variant="body" color="muted">{t('exercises.picker.empty')}</AppText>
                </View>
              )
            }
            ListFooterComponent={
              <View>
                {
                  // A later page failing under rows that did arrive: without this the list
                  // just stops, which reads as the end of the catalogue.
                  // Keyed on the rows actually listed, not on what loaded: with every loaded
                  // exercise already selected the list is empty, and the slot above would
                  // render the same failure a second time.
                  listError && available.length > 0 ? (
                    <ErrorState title={t('exercises.picker.loadMoreFailed')} message={listError} onRetry={retryList} />
                  ) : hasMore && available.length > 0 ? (
                    <View className="flex-row items-center justify-center gap-2 py-4">
                      <ActivityIndicator color={accent} />
                      <AppText variant="caption" color="muted">{t('common.loadingMore')}</AppText>
                    </View>
                  ) : null
                }
              </View>
            }
          />
        )}
        {several ? (
          <View className="px-5 pb-2 pt-2">
            <Button size="pill" title={t('exercises.picker.addCount', { count: ticked.length })} onPress={() => onSelectMany!(ticked)} />
          </View>
        ) : null}
        </KeyboardAvoid>
        <ExerciseFilterSheet
          open={sheetOpen}
          query={debouncedQuery}
          groups={groups}
          parts={parts}
          values={filters}
          onChange={change}
          onReset={() => setFilters(emptyFilters(groups))}
          onClose={() => setSheetOpen(false)}
        />
      </SafeAreaView>
      </SafeAreaProvider>
      <HowToSheet
        exercise={looking}
        action={howToAction ?? t(allowCreate ? 'workouts.howTo.add' : 'workouts.howTo.choose')}
        onAction={(exercise) => { setLooking(null); pick(exercise) }}
        onClose={() => setLooking(null)}
      />
      </View>
      </View>
    </Modal>
  )
}
