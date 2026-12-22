import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { router, usePathname, type Href } from 'expo-router'
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, TextInput, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { useStableCallback } from '../../hooks/useStableCallback'
import { ArrowLeft, Check, Dumbbell, Play, Plus, Search, X } from '../ui/icons'
import { exerciseCatalogEmpty, exerciseNameFromQuery, exerciseNameMatchesQuery, hasEquipmentToShow, EXERCISE_PAGE_SIZE, EXERCISE_SEARCH_DEBOUNCE_MS, useTranslation, type Exercise } from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton } from '../ui'
import { FIELD_FOCUS_RING, interactive, NO_INPUT_OUTLINE } from '../ui/interaction'
import { Sky } from '../ui/Sky'
import { client } from '../../lib/lyftr'
import { requestExerciseCreate } from '../../lib/exerciseCreateRequests'
import { useServerInfiniteList } from '../../hooks/useServerInfiniteList'
import { MAX_CUSTOM_EXERCISES, useMyExercises } from '../../hooks/useMyExercises'
import { useTheme } from '../../theme/useTheme'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { equipmentLabel, muscleChipLabel, muscleLabel } from '../../utils/exerciseUtils'
import { ExerciseImage } from './ExerciseImage'
import { CustomBadge } from './CustomBadge'
import { ExerciseGroupHeading } from './ExerciseGroupHeading'
import { MyExercisesRetry } from './MyExercisesRetry'
import { HowToSheet } from './HowToSheet'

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
  /** What How to's foot button says: what a pick from it does. */
  howToAction?: string
  /** Picks several: a tap marks a row, and the button at the foot adds them in the order marked. */
  many?: { label: (count: number) => string; onAdd: (exercises: Exercise[]) => void }
}


// Memoised with a stable onSelect: a keystroke in the search box re-rendered every row (~180)
// and rebuilt every separator, during a live workout.
const PickerRow = memo(function PickerRow({ exercise, onSelect, onLook, marked }: { exercise: Exercise; onSelect: (exercise: Exercise) => void; onLook: (exercise: Exercise) => void; marked?: boolean }) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const label = [exercise.name, exercise.is_custom ? t('exercises.custom.badge') : null, muscleChipLabel(exercise.muscle_group), hasEquipmentToShow(exercise.equipment) ? equipmentLabel(exercise.equipment) : null].filter(Boolean).join(', ')
  return (
    // Two targets side by side: the picture shows how it is done, the rest of the line picks it.
    <View className="flex-row items-center">
      <Pressable
        testID={`exercise-picker-look-${exercise.id}`}
        accessibilityRole="button"
        accessibilityLabel={t('workouts.howTo.open', { name: exercise.name })}
        onPress={() => onLook(exercise)}
        className={`py-3 pl-3 active:opacity-60 ${interactive('hover:opacity-80')}`}
      >
        <ExerciseImage url={exercise.image_url} photo={{ exerciseId: exercise.id, photoId: exercise.photo_id }} />
        <View className="absolute bottom-2 right-[-4px] h-5 w-5 items-center justify-center rounded-full bg-surface-raised">
          <Play size={10} color={accent} />
        </View>
      </Pressable>
    <Pressable
      accessibilityRole={marked === undefined ? 'button' : 'checkbox'}
      accessibilityState={marked === undefined ? undefined : { checked: marked }}
      aria-checked={marked}
      accessibilityLabel={label}
      onPress={() => onSelect(exercise)}
      className="min-w-0 flex-1 flex-row items-center gap-3 py-3 pl-3 pr-3 active:bg-surface-muted/60"
    >
      <View className="flex-1">
        <AppText variant="subheading" numberOfLines={2}>{exercise.name}</AppText>
        <View className="mt-0.5 flex-row flex-wrap items-center gap-1.5">
          {exercise.is_custom ? <CustomBadge /> : null}
          {/* Neutral muscle chip: a whole scrolling list of loud per-muscle colors
              reads busy and there's no "best"/PR signal here to reserve color for —
              keep the taxonomy legible but let the exercise name be the hero. */}
          <View className="rounded border border-surface-border bg-surface-muted px-1.5 py-0.5">
            <AppText variant="caption" color="muted" className="capitalize">
              {muscleLabel(exercise.muscle_group)}
            </AppText>
          </View>
          {hasEquipmentToShow(exercise.equipment) ? (
            <AppText variant="caption" color="muted">
              {equipmentLabel(exercise.equipment)}
            </AppText>
          ) : null}
        </View>
      </View>
      {marked === undefined ? null : (
        <View className={`h-8 w-8 items-center justify-center rounded-full ${marked ? 'bg-cta' : ''}`}>
          {marked ? <Check size={18} color={colors.ctaInk} /> : <Plus size={20} color={accent} />}
        </View>
      )}
    </Pressable>
    </View>
  )
})

// A module-level component: an inline one is a new type every render, so React rebuilt every
// separator on each keystroke.
const RowSeparator = memo(function RowSeparator() {
  return <View className="ml-[56px] h-px bg-surface-border/60" />
})

// Port of web/components/ExercisePicker.tsx as a full-screen RN Modal (the web
// portals a fixed overlay; the caller conditionally mounts us the same way, so
// search state resets per open — a routed screen can't hand the picked Exercise
// back to the form without a store detour, hence Modal).

// "Create <query>": first row of the list, so it is one tap away with results on screen or none.
const CreateRow = memo(function CreateRow({ name, onPress }: { name: string; onPress: () => void }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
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

// The Create row rides in the list's data so it can sit after the exact match, wherever paging is.
const CREATE_ITEM = { createRow: true } as const
type ListItem = Exercise | typeof CREATE_ITEM
const CREATE_KEY = 'create'
const itemKey = (e: ListItem) => ('createRow' in e ? CREATE_KEY : String(e.id))

export function ExercisePicker({ selectedIds, onSelect, onClose, title, subtitle, allowCreate = true, muscle, howToAction, many }: Props) {
  const [marked, setMarked] = useState<Exercise[]>([])
  const select = useStableCallback((exercise: Exercise) => {
    if (!many) { onSelect(exercise); return }
    setMarked((m) => (m.some((e) => e.id === exercise.id) ? m.filter((e) => e.id !== exercise.id) : [...m, exercise]))
  })
  // One made just now is added at once: the picker is gone by the time it is saved.
  const created = useStableCallback((exercise: Exercise) => (many ? many.onAdd([exercise]) : onSelect(exercise)))
  const several = !!many
  const isMarked = (exercise: Exercise) => (many ? marked.some((e) => e.id === exercise.id) : undefined)
  // How to over the list; the list and the search stay as they were behind it.
  const [looking, setLooking] = useState<Exercise | null>(null)
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [only, setOnly] = useState(muscle)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), EXERCISE_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // Every page comes from the server's copy of open-exercise-db. The client
  // used to cache the whole unfiltered catalog on first open and slice it locally;
  // that made each install a copy of a database it does not own, and on a phone it
  // is the difference between one 50-row response and ~873 rows of JSON.
  const fetcher = useCallback(
    (offset: number, limit: number) =>
      client.exerciseAPI
        .list({ ...(debouncedQuery ? { q: debouncedQuery } : {}), ...(only ? { muscle_group: only } : {}), page: offset / limit + 1 })
        .then((data) => data ?? []),
    [debouncedQuery, only]
  )

  const {
    items: exercises, loadMore, hasMore, loading, initialLoading, error: listError, retry: retryList, reload,
  } = useServerInfiniteList<Exercise>({
    fetcher,
    pageSize: EXERCISE_PAGE_SIZE,
    deps: [debouncedQuery, only],
  })

  const available = exercises.filter((e) => !selectedIds.includes(e.id))

  // All of yours, as the server caps them (stores.MaxCustomExercises): the merge target is picked
  // from this list, and one past a cut would be reachable only by searching for it.
  const mine = useMyExercises({ q: debouncedQuery, muscle_group: only }, MAX_CUSTOM_EXERCISES)
  // Your own exercises are listed even where Create is not offered: merging one duplicate of
  // yours into another is the commonest merge there is.
  const myRows = useMemo(
    () => (mine.supported ? mine.items.filter((e) => !selectedIds.includes(e.id)) : []),
    [mine.supported, mine.items, selectedIds],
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
  const base = usePathname().startsWith('/programs') ? '/programs' : '/workouts'
  // The picker is an RN Modal and must be gone before the route changes, or the page would open
  // underneath it. What the caller does with the created exercise is parked with the request
  // and run by the page on save, exactly as for a pick.
  const openCreate = useCallback(() => {
    const request = requestExerciseCreate(created)
    onClose()
    router.push({ pathname: `${base}/exercise/new`, params: { name: createName, request } } as unknown as Href)
  }, [created, onClose, base, createName])
  const createRow = useMemo(() => showCreate ? <CreateRow name={createName} onPress={openCreate} /> : null, [showCreate, createName, openCreate])
  const listData = useMemo<ListItem[]>(
    () => catalogExact > 0 ? [...available.slice(0, catalogExact), CREATE_ITEM, ...available.slice(catalogExact)] : available,
    [available, catalogExact],
  )
  const renderRow = useCallback(
    ({ item }: { item: ListItem }) => 'createRow' in item ? createRow : <PickerRow exercise={item} onSelect={select} onLook={setLooking} marked={isMarked(item)} />,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [select, createRow, marked, several],
  )
  // From lg on web a centred panel over the dimmed app, like gym mode (GymFrame.web), rather
  // than a phone screen stretched across the desktop and over the sidebar.
  const { lg } = useBreakpoint()
  const panel = Platform.OS === 'web' && lg

  return (
    // Android: the modal's window covers both system bars, so the page paints them; without it they stay grey.
    <Modal visible transparent={panel} statusBarTranslucent navigationBarTranslucent animationType={panel ? 'fade' : 'slide'} onRequestClose={onClose}>
      <View className={panel ? 'flex-1 items-center justify-center bg-black/60 p-6' : 'flex-1'}>
      <View className={panel ? 'h-full max-h-[56rem] w-full max-w-2xl overflow-hidden rounded-2xl border border-surface-border bg-surface-base shadow-2xl' : 'flex-1'}>
      {/* A Modal renders in its own native view hierarchy outside the app's
          SafeAreaProvider, so SafeAreaView's top inset resolves to 0 there and the
          header rides up under the status bar/notch. Nest a provider inside the modal
          so insets are re-measured for its window (the documented RN fix). */}
      <SafeAreaProvider>
      <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']}>
        <Sky page />
        {/* Header */}
        <View className="flex-row items-center gap-3 border-b border-surface-border px-4 pb-4 pt-3">
          <IconButton icon={ArrowLeft} label={t('exercises.picker.close')} variant="ghost" size="md" onPress={onClose} />
          <View className="flex-1">
            {/* Large title (matches the sibling "Log Workout" screen title) — the
                18px heading read undersized for a full-screen surface. A caller's title
                carries a name ("Merge “…” into"), so it wraps rather than running off. */}
            <AppText variant="title" headingLevel={2} numberOfLines={2}>{title ?? t('exercises.picker.title')}</AppText>
            {subtitle ? <AppText variant="caption" color="muted">{subtitle}</AppText> : null}
          </View>
        </View>

        {/* Search — local composed input (not the shared Field, which has no leading
            slot) so the magnifier icon reads as a native search bar. Same value/
            onChangeText/behavior as before; only the chrome changed. */}
        <View className="border-b border-surface-border px-4 py-3">
          <View
            className={`flex-row items-center gap-2.5 rounded-xl border border-surface-border px-3.5 ${FIELD_FOCUS_RING}`}
            style={{ minHeight: 48, backgroundColor: colors.overlay }}
          >
            <Search size={18} color={colors.txMuted} strokeWidth={2.2} />
            <TextInput
              className="flex-1 font-sans text-base text-tx-primary"
              style={NO_INPUT_OUTLINE}
              accessibilityLabel={t('exercises.picker.search')}
              value={query}
              onChangeText={setQuery}
              placeholder={t('exercises.picker.search')}
              placeholderTextColor={colors.txMuted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>
        </View>

        {only ? (
          <Pressable
            testID="exercise-picker-muscle"
            onPress={() => setOnly(undefined)}
            accessibilityRole="button"
            accessibilityLabel={`${muscleChipLabel(only)}. ${t('exercises.picker.allMuscles')}`}
            className="ml-4 mt-2 min-h-11 flex-row items-center gap-2 self-start rounded-full border border-surface-border bg-surface-muted px-4 active:opacity-70"
          >
            <AppText variant="bodySemibold" className="capitalize">{muscleChipLabel(only)}</AppText>
            <X size={16} color={colors.txMuted} />
          </Pressable>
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
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 8 }}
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
                          <PickerRow exercise={e} onSelect={select} onLook={setLooking} marked={isMarked(e)} />
                          {i === mineExact - 1 ? <><RowSeparator />{createRow}</> : null}
                        </View>
                      ))}
                      {available.length > 0 ? (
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
        {many && marked.length ? (
          <View className="px-4 pb-2 pt-2">
            <Button size="pill" title={many.label(marked.length)} onPress={() => many.onAdd(marked)} />
          </View>
        ) : null}
      </SafeAreaView>
      </SafeAreaProvider>
      <HowToSheet
        exercise={looking}
        action={howToAction ?? t(allowCreate ? 'workouts.howTo.add' : 'workouts.howTo.choose')}
        onAction={(exercise) => { setLooking(null); select(exercise) }}
        onClose={() => setLooking(null)}
      />
      </View>
      </View>
    </Modal>
  )
}
