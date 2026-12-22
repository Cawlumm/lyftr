import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, FlatList, Platform, Pressable, ScrollView, View } from 'react-native'
import { router, useFocusEffect, type Href } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ChevronRight, Dumbbell, Plus, SearchX } from '../ui/icons'
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated'
import {
  EXERCISE_PAGE_SIZE, EXERCISE_SEARCH_DEBOUNCE_MS,
  activeFilterCount, emptyFilters, exerciseBrowseFiltered, exerciseBrowseParams, exerciseCatalogEmpty, exerciseNameFromQuery,
  setFilter, useTranslation,
  type Exercise, type FilterValues,
} from '@lyftr/shared'
import {
  ActiveFilters, AppText, Button, EmptyState, ErrorState, FilterButton, IconButton,
  PageHeader, SearchField, Skeleton, interactive, scrollBleed, useCardGrid,
} from '../ui'
import { client, useServerInfo } from '../../lib/lyftr'
import { haptic } from '../../lib/haptics'
import { OptionChip } from '../ui/IconTileGroup'
import { ExerciseFilterSheet } from '../exercises/ExerciseFilterSheet'
import { ExerciseRow } from '../exercises/ExerciseRow'
import { useDone, usePlates } from '../exercises/useDone'
import { browseGroups, offeredParts, partFilter, partOf } from '../exercises/words'
import { useMyExercises } from '../../hooks/useMyExercises'
import { useServerInfiniteList } from '../../hooks/useServerInfiniteList'
import { useTheme } from '../../theme/useTheme'
import { PRESS } from '../ui/interaction'
import { Sky } from '../ui/Sky'
import { useTabBarInset } from '../shell/barLayout'
import { ExerciseGroupHeading } from './ExerciseGroupHeading'
import { MyExercisesRetry } from './MyExercisesRetry'

// The custom group above the catalog: this many rows at most, and past it a "See all" row.
const MY_GROUP_FETCH = 6
const MY_GROUP_SHOWN = 5
// How many of yours a search puts first: the server's largest page.
const YOURS_FIRST = 100
const NONE: Exercise[] = []

// Row-shaped placeholders for the first load, so the list fills in rather than popping in
// after a spinner. Same thumbnail size and two text lines as BrowseRow.
function BrowseSkeleton() {
  return (
    <View className="px-5 py-2">
      {Array.from({ length: 8 }, (_, i) => (
        <View key={i} className="flex-row items-center gap-3 px-3 py-3">
          <Skeleton width={56} height={56} radius={12} />
          <View className="flex-1 gap-2">
            <Skeleton width="65%" height={14} />
            <Skeleton width="35%" height={11} />
          </View>
        </View>
      ))}
    </View>
  )
}

// Module-level so a render does not make a new component type, which rebuilt every separator
// on each keystroke.
const RowSeparator = memo(function RowSeparator() {
  return <View className="ml-[68px] h-px bg-surface-border/60" />
})
const GridGap = memo(function GridGap() {
  return <View className="h-3" />
})

// The third part of Train: what you have done first, each with your best, then everything else by
// search, a body part or the filters. Server-paged like the picker.
export function ExerciseBrowser({ initialQuery = '', initialFilters, header }: {
  initialQuery?: string
  initialFilters?: FilterValues
  /** A header of the page's own, given the add button; without it, back and the catalogue's title. */
  header?: (add: ReactNode) => ReactNode
} = {}) {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const { accent } = useTheme()
  const grid = useCardGrid({ lg: 2, xl: 2 })
  const { wide, cellStyle } = grid
  const plates = usePlates()
  const doneOf = useDone()
  const info = useServerInfo()
  const yoursOn = !!info?.exercise_yours
  const [tab, setTab] = useState<'yours' | 'all'>('yours')
  const row = useCallback((item: Exercise, card: boolean) => <ExerciseRow exercise={item} done={doneOf(item)} plates={plates} card={card} />, [doneOf, plates])
  const renderRow = useCallback(
    ({ item }: { item: Exercise }) => (wide ? <View style={cellStyle}>{row(item, true)}</View> : row(item, false)),
    [wide, cellStyle, row],
  )
  const [query, setQuery] = useState(initialQuery)
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery)
  const [filters, setFilters] = useState<FilterValues>(() => initialFilters ?? emptyFilters(browseGroups({ includeMine: true })))
  const [sheetOpen, setSheetOpen] = useState(false)
  // Whether the user has any custom exercise at all, whatever the search: it decides whether
  // "Custom only" is offered in the filter sheet.
  const anyMine = useMyExercises({}, 1)
  const { muscle, equipment, show } = filters
  const groups = browseGroups({ includeMine: anyMine.supported && (anyMine.items.length > 0 || show === 'mine') })
  const count = activeFilterCount(groups, filters)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), EXERCISE_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // On web the URL carries the search and filters, so reload and Back from an exercise restore
  // them (the route seeds from it). setParams replaces the history entry rather than pushing, so
  // Back leaves the page instead of stepping through filter states. The box and the URL change
  // together; only the request waits out the debounce, or opening an exercise inside that
  // window would drop the search. Native has no URL and stays as it was.
  useEffect(() => {
    if (Platform.OS !== 'web') return
    router.setParams({ q: query.trim() || undefined, muscle: muscle ?? undefined, equipment: equipment ?? undefined, show: show ?? undefined })
  }, [query, muscle, equipment, show])

  const filtered = exerciseBrowseFiltered({ query: debouncedQuery, muscle, equipment })
  const browseParams = exerciseBrowseParams({ query: debouncedQuery, muscle, equipment })
  // Narrowed by words or filters, yours come first from all you have done; else from what you made.
  const yoursFirst = filtered && yoursOn
  const my = useMyExercises(browseParams, yoursFirst ? YOURS_FIRST : MY_GROUP_FETCH, yoursFirst ? 'yours' : 'mine')
  const supported = anyMine.supported
  // A server without custom exercises has no mine=true; the filter can only apply if it is there.
  const mineOn = supported && show === 'mine'
  const yoursView = yoursOn && tab === 'yours' && !filtered && !mineOn
  const mineReload = () => { my.reload(); anyMine.reload() }

  const fetcher = useCallback(
    (offset: number, limit: number) =>
      client.exerciseAPI
        .list({ ...browseParams, ...(mineOn ? { mine: true } : {}), ...(yoursView ? { yours: true } : {}), page: offset / limit + 1 })
        .then((data) => {
          // Nothing of yours yet: the whole list, rather than an empty page.
          if (yoursView && offset === 0 && !data?.length) setTab('all')
          return data ?? []
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [debouncedQuery, muscle, equipment, mineOn, yoursView]
  )

  const {
    items: exercises, loadMore, hasMore, loading, initialLoading, refreshing, staleResults,
    error: listError, retry: retryList, reload,
  } = useServerInfiniteList<Exercise>({
    fetcher,
    pageSize: EXERCISE_PAGE_SIZE,
    deps: [debouncedQuery, muscle, equipment, mineOn, yoursView],
  })



  // Coming back from the create page (or an exercise's page, where one can be renamed or archived)
  // the lists revalidate in place; the first focus is the load that is already under way.
  const refresh = useRef(() => {})
  refresh.current = () => { mineReload(); void reload() }
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    refresh.current()
  }, []))

  // Eased rather than snapped, so a fresh query reads as the same list updating.
  const fade = useAnimatedStyle(
    () => ({ opacity: withTiming(refreshing ? 0.5 : 1, { duration: 150 }) }),
    [refreshing],
  )
  const resetFilters = () => setFilters(emptyFilters(groups))
  // The hook keeps the previous query's rows when a new query's first page fails; shown as they
  // are they read as its results, so the failure takes their place.
  const myGroup = mineOn || yoursView ? [] : my.items
  const myShown = !yoursFirst && myGroup.length >= MY_GROUP_FETCH ? myGroup.slice(0, MY_GROUP_SHOWN) : myGroup
  const hasMyGroup = !yoursFirst && myShown.length > 0
  const mineIds = new Set(myShown.map((e) => e.id))
  const listed = staleResults ? [] : exercises
  // Under words or filters yours are rows of the list itself, so hundreds of them are drawn only as
  // they come into sight; the header holds the few of the unfiltered group.
  const lead = yoursFirst ? myShown : NONE
  const head = yoursFirst ? NONE : myShown
  const shown = yoursFirst ? [...lead, ...listed.filter((e) => !mineIds.has(e.id))] : listed
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))
  const openCreate = () => {
    const name = exerciseNameFromQuery(query)
    router.push({ pathname: '/workouts/exercise/new', params: name ? { name } : {} } as unknown as Href)
  }
  const changeFilter = (key: string, value: string | null) => setFilters((f) => setFilter(f, key, value))

  const part = partOf(muscle)
  const parts = offeredParts(yoursOn)
  const chip = (key: string, label: string, on: boolean, onPress: () => void) => (
    <OptionChip key={key} check={false} accessibilityRole="button" accessibilityState={{ selected: on }} label={label} on={on} onPress={() => { haptic.select(); onPress() }} />
  )
  const chooseTab = (next: 'yours' | 'all') => { setTab(next); setFilters((f) => setFilter(f, 'muscle', null)) }
  // A whole part is shown by its chip in the row; anything narrower by a chip of its own.
  const wholePart = !!part && muscle === partFilter(part)
  const active = wholePart ? { ...filters, muscle: null } : filters
  const newName = exerciseNameFromQuery(query)
  const nothingFound = supported && !!debouncedQuery.trim() && !mineOn && !listError && shown.length === 0 && !hasMyGroup && !loading

  const bodyChips = [
    ...(yoursOn ? [chip('yours', t('exercises.browse.yours'), yoursView, () => chooseTab('yours'))] : []),
    chip('all', t('exercises.browse.all'), !yoursView && !muscle, () => chooseTab('all')),
    ...parts.map((p) => chip(p.value, t(p.labelKey), part?.value === p.value, () => changeFilter('muscle', partFilter(p)))),
  ]

  const add = supported ? (
    <IconButton icon={Plus} label={t('exercises.custom.add')} variant="ghost" size="md" onPress={openCreate} />
  ) : undefined

  const content = (
    <>
      <View className="px-5 pb-3 pt-3">
        {header ? header(add) : (
          <PageHeader
            back={{ onPress: goBack, label: t('exercises.browse.backToWorkouts') }}
            title={t('exercises.browse.title')}
            subtitle={t('exercises.browse.subtitle')}
            action={add}
          />
        )}
      </View>

      <View className="px-5 pb-2">
        <SearchField value={query} onChangeText={setQuery} placeholder={t('exercises.picker.search')} accessibilityLabel={t('exercises.picker.search')} trailing={<FilterButton bare active={count} onPress={() => setSheetOpen(true)} />} />
      </View>

      <View role="group" aria-label={t('exercises.browse.chips')}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-2 px-5 pb-2">
          {bodyChips}
        </ScrollView>
      </View>

      {activeFilterCount(groups, active) > 0 ? (
        <View className="pb-2">
          <ActiveFilters groups={groups} values={active} onRemove={(key) => changeFilter(key, null)} />
        </View>
      ) : null}

      <ExerciseFilterSheet
        open={sheetOpen}
        query={debouncedQuery}
        groups={groups}
        parts={parts}
        values={filters}
        onChange={changeFilter}
        onReset={resetFilters}
        onClose={() => setSheetOpen(false)}
      />

      {initialLoading ? (
        <BrowseSkeleton />
      ) : (
        // Fade the stale rows while a new query or filter revalidates (they swap in place when
        // the fresh page lands); the search field and filters above stay interactive.
        // flex in style, not className: on web the className never reached Reanimated's View, so
        // the list grew to its content, never scrolled, and paged in the whole catalogue.
        <Animated.View style={[{ flex: 1 }, fade]}>
          <FlatList
            key={grid.key}
            numColumns={grid.numColumns}
            columnWrapperStyle={grid.columnWrapperStyle}
            style={grid.wide ? scrollBleed : undefined}
            data={shown}
            keyExtractor={(e) => String(e.id)}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 0, paddingBottom: 8 + barInset }}
            ItemSeparatorComponent={grid.wide ? GridGap : RowSeparator}
            renderItem={renderRow}
            initialNumToRender={10}
            windowSize={9}
            removeClippedSubviews={Platform.OS === 'android'}
            ListHeaderComponent={!mineOn && !yoursView && my.failed ? (
              <View className="pb-2"><MyExercisesRetry onRetry={my.reload} /></View>
            ) : hasMyGroup ? (
              <View className="pb-2">
                <ExerciseGroupHeading>{t('exercises.custom.yours')}</ExerciseGroupHeading>
                {wide ? (
                  <View style={[{ flexDirection: 'row', flexWrap: 'wrap' }, grid.columnWrapperStyle, { rowGap: 12 }]}>
                    {head.map((e) => <View key={e.id} style={cellStyle}>{row(e, true)}</View>)}
                  </View>
                ) : head.map((e, i) => (
                  <View key={e.id}>
                    {i > 0 ? <RowSeparator /> : null}
                    {row(e, false)}
                  </View>
                ))}
                {myGroup.length >= MY_GROUP_FETCH ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => changeFilter('show', 'mine')}
                    className={`min-h-[44px] flex-row items-center justify-between px-3 py-2 ${PRESS.row} ${interactive('hover:bg-surface-muted/60', { inset: true })}`}
                  >
                    <AppText variant="bodySemibold" style={{ color: accent }}>{t('exercises.custom.seeAllMine')}</AppText>
                    <ChevronRight size={16} color={accent} />
                  </Pressable>
                ) : null}
                {/* Only over catalog rows: a search that matches only yours would leave it heading nothing. */}
                {shown.length > 0 ? <ExerciseGroupHeading>{t('exercises.custom.catalog')}</ExerciseGroupHeading> : null}
              </View>
            ) : undefined}
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            ListEmptyComponent={
              // "No exercises found" is only true if we heard back; on a failed fetch it would
              // read as an empty catalogue rather than a connection that dropped.
              listError ? (
                <ErrorState title={t('exercises.picker.loadFailed')} message={listError} onRetry={retryList} />
              ) : hasMyGroup ? <View /> : nothingFound ? (
                <View className="gap-1">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('exercises.custom.createRowLabel', { name: newName })}
                    onPress={openCreate}
                    className={`min-h-[64px] flex-row items-center gap-3 py-2 ${PRESS.row} ${interactive('hover:bg-surface-muted/60', { inset: true })}`}
                  >
                    <View className="h-14 w-14 items-center justify-center rounded-xl bg-brand-500/10">
                      <Plus size={22} color={accent} />
                    </View>
                    <View className="min-w-0 flex-1">
                      <AppText variant="subheading" numberOfLines={2}>{t('exercises.custom.createRow', { name: newName })}</AppText>
                      <AppText variant="body" color="secondary" className="text-[14px]">{t(filtered && count > 0 ? 'exercises.browse.noMatchBody' : 'exercises.browse.noSuchName')}</AppText>
                    </View>
                    <ChevronRight size={16} color={accent} />
                  </Pressable>
                  {count > 0 ? <Button variant="secondary" title={t('filters.reset')} onPress={resetFilters} /> : null}
                </View>
              ) : yoursView ? <View /> : mineOn ? (
                <EmptyState
                  compact
                  icon={SearchX}
                  title={filtered ? t('exercises.custom.mineNoMatchTitle') : t('exercises.custom.mineEmptyTitle')}
                  subtitle={filtered ? undefined : t('exercises.custom.mineEmptyBody')}
                  action={count > 0
                    ? <Button variant="secondary" title={t('filters.reset')} onPress={resetFilters} />
                    : undefined}
                />
              ) : exerciseCatalogEmpty(filtered, { items: exercises, hasMore, error: listError }) ? (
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
                <EmptyState
                  compact
                  icon={SearchX}
                  title={filtered ? t('exercises.browse.noMatchTitle') : t('exercises.picker.empty')}
                  subtitle={filtered
                    ? (count > 0 ? t('exercises.browse.noMatchBody') : t('common.tryDifferentSearch'))
                    : undefined}
                  action={count > 0
                    ? <Button variant="secondary" title={t('filters.reset')} onPress={resetFilters} />
                    : undefined}
                />
              )
            }
            ListFooterComponent={
              listError && shown.length > 0 ? (
                <ErrorState title={t('exercises.picker.loadMoreFailed')} message={listError} onRetry={retryList} />
              ) : hasMore && shown.length > 0 ? (
                <View className="flex-row items-center justify-center gap-2 py-4">
                  <ActivityIndicator color={accent} accessibilityLabel={Platform.OS === 'web' ? t('common.loadingMore') : undefined} />
                  <AppText variant="caption" color="muted">{t('common.loadingMore')}</AppText>
                </View>
              ) : undefined
            }
          />
        </Animated.View>
      )}
    </>
  )

  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top']}>
      <Sky page />
      <View role={Platform.OS === 'web' ? 'main' : undefined} className={grid.wide ? 'mx-auto w-full max-w-6xl flex-1' : 'flex-1'}>
        {content}
      </View>
    </SafeAreaView>
  )
}
