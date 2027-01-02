import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Image, Platform, Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { addDays } from 'date-fns/addDays'
import {
  dateToDay, dayToLocalDate, entryDay, entryToResult, mealForHour, mergePendingFood, portionOf, relativeDayLabel, todayStr, uiMessage,
  useAsyncAction, useFavorites, useTranslation, type FoodLog, type FoodMeal, type FoodOutboxEntry, type FoodPortion, type UiMessage,
} from '@lyftr/shared'
import {
  AppText, Button, DateInput, IconButton, interactive, Screen, scrollBleed, Skeleton, Toast,
} from '../ui'
import { BRAND_IMAGES } from '../ui/brand'
import { AlertCircle, ChevronLeft, ChevronRight, CloudOff, Copy, ScanBarcode } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { RoundButton } from '../ui/RoundButton'
import { Notice } from '../ui/Notice'
import { MEALS } from '../nutrition/nutritionMeta'
import { cameraAvailable } from '../nutrition/BarcodeScannerLoader'
import { useTabBarInset } from '../shell/barLayout'
import { addFoods, addMany, onDay, removeFood, say, useFoodNotice, withdraw } from '../../lib/addFood'
import { haptic } from '../../lib/haptics'
import { client, useAuthStore, useLogOutbox, useServerStore, useSettingsStore, useUsualFood } from '../../lib/lyftr'
import { pendingAsFoodLog, useLogUploads } from '../../lib/pendingUploads'
import { useOnNewDay } from '../../lib/newDay'
import { useOnReceived } from '../../lib/received'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useTheme } from '../../theme/useTheme'
import { AmountSheet, type AmountTarget } from './AmountSheet'
import { DayBowl } from './DayBowl'
import { DayNumbersSheet } from './DayNumbersSheet'
import { MealRow, type Again } from './MealRow'
import { FoodToast } from './FoodToast'
import { TargetsSheet } from './TargetsSheet'
import { useTargets } from './useTargets'
import { grams, kcalOf, whole } from './words'

const MASCOT = BRAND_IMAGES.mascotBowl
// The figure shrinks before it wraps at large text; a browser does not scale text, and would cut it.
const ONE_LINE = Platform.OS === 'web' ? {} : { numberOfLines: 1, adjustsFontSizeToFit: true }

type Editing = AmountTarget & { entry?: FoodLog; pendingId?: string }
const entryResult = (f: FoodPortion) => entryToResult(f as FoodLog)

// The day: what is left, then the four meals, each once.
export function FoodDay() {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const { width, height } = useWindowDimensions()
  const small = width < 380 || height < 780
  const params = useLocalSearchParams<{ entry?: string; pending?: string; date?: string }>()
  const goals = useTargets()
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const yesterdayKept = useUsualFood((s) => s.yesterday)
  const keptDay = useUsualFood((s) => s.date)
  const usual = useUsualFood((s) => s.usual)
  const favorites = useFavorites(client.savedFoodsAPI)
  const keptFavorites = useUsualFood((s) => s.favorites)
  const { setSavedFoods } = favorites
  useEffect(() => { setSavedFoods(keptFavorites) }, [keptFavorites, setSavedFoods])

  const [day, setDay] = useState(todayStr())
  const [logs, setLogs] = useState<FoodLog[]>([])
  const [loaded, setLoaded] = useState<string | null>(null)
  const [error, setError] = useState<UiMessage | null>(null)
  const [pulling, setPulling] = useState(false)
  const [targets, setTargets] = useState(false)
  const [numbers, setNumbers] = useState(false)
  const [open, setOpen] = useState<FoodMeal | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const request = useRef(0)
  const today = todayStr()
  useEffect(() => { setOpen(null) }, [day])
  // Left on today, the page goes along when that becomes another day; an earlier one stays open.
  const lastToday = useRef(today)
  useEffect(() => {
    const was = lastToday.current
    lastToday.current = today
    if (was !== today) setDay((d) => (d === was ? today : d))
  }, [today])

  const load = useCallback(async (date: string) => {
    // Last request wins: paging back on a slow line must not let an earlier day own the screen.
    const id = ++request.current
    setError(null)
    try {
      const list = await client.foodAPI.list(date)
      if (!Array.isArray(list)) throw new Error('unreadable')
      if (id !== request.current) return
      setLogs(list)
      setLoaded(date)
    } catch (err) {
      if (id === request.current) setError({ key: 'errors.unknown', cause: err })
    }
  }, [])
  const keep = useCallback(() => useUsualFood.getState().sync(todayStr(), new Date().getHours()), [])
  const reload = useCallback(() => Promise.all([load(day), keep()]), [day, load, keep])

  useEffect(() => { void fetchSettings() }, [fetchSettings])
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  useOnReceived(reload)
  useOnNewDay(reload)
  // Something was taken back, maybe from another page or after its request landed late.
  const changed = useFoodNotice((s) => s.changed)
  const seen = useRef(changed)
  useEffect(() => {
    if (seen.current === changed) return
    seen.current = changed
    void reload()
  }, [changed, reload])

  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  const uploads = useLogUploads()
  const answered = loaded === day
  const pending = useMemo<FoodOutboxEntry[]>(
    () => (userId == null ? [] : mergePendingFood(answered ? logs : [], null, uploads, day, serverUrl, userId).pending),
    [logs, answered, uploads, day, serverUrl, userId],
  )
  // An upload landing changes what the server holds for this day: read it again.
  const lastPending = useRef({ day, length: pending.length })
  useEffect(() => {
    if (lastPending.current.day === day && pending.length < lastPending.current.length) void load(day)
    lastPending.current = { day, length: pending.length }
  }, [pending.length, day, load])

  // A link to one entry (/nutrition/7, or "edit and retry") opens its sheet over its day; one to a
  // day (?date=, a bowl of food over time) shows that day.
  const openEntry = useCallback((entry: FoodLog) => {
    haptic.select()
    setEditing({ food: portionOf(entry), meal: entry.meal, day: entryDay(entry), editing: true, entry })
  }, [])
  const openPending = useCallback((clientId: string) => {
    const held = useLogOutbox.getState().entries.find((e) => e.client_id === clientId)
    if (!held || held.kind !== 'food.log') { setError({ key: 'food.log.pendingGone' }); return }
    const log = pendingAsFoodLog(held)
    setEditing({ food: portionOf(log), meal: log.meal, day: held.payload.logged_on, editing: true, pendingId: clientId })
  }, [])
  useEffect(() => {
    if (params.pending) openPending(params.pending)
    else if (params.entry) {
      client.foodAPI.get(Number(params.entry))
        .then((e) => { setDay(entryDay(e)); openEntry(e) })
        .catch((err) => setError({ key: 'food.log.editLoadFailed', cause: err }))
    } else if (params.date) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.date <= todayStr() && !Number.isNaN(+dayToLocalDate(params.date))) setDay(params.date)
    } else return
    router.setParams({ entry: undefined, pending: undefined, date: undefined })
  }, [params.entry, params.pending, params.date, openEntry, openPending])

  const copy = useAsyncAction(async (foods: FoodPortion[], meal: FoodMeal, on: string) => {
    await addFoods(foods, { meal, day: on })
    await load(day)
  }, t('common.saveFailed'))
  const copyDay = useAsyncAction(async () => {
    // All at once: one refused stops nothing, and one Undo covers what was kept.
    await addMany(counted.map((l) => ({ food: portionOf(l), meal: l.meal, day: today })))
    setDay(today)
  }, t('common.saveFailed'))

  const copying = copy.busy || copyDay.busy
  const entries = answered ? logs : []
  const counted = [
    ...entries,
    ...pending.filter((e) => e.state === 'pending').map(pendingAsFoodLog),
  ]
  const eaten = kcalOf(counted)
  const eatenProtein = counted.reduce((n, f) => n + (f.protein || 0), 0)
  const target = goals.calories
  const left = Math.round((target ?? 0) - eaten)
  const isToday = day === today
  const move = (by: number) => { haptic.select(); setDay(dateToDay(addDays(dayToLocalDate(day), by))) }
  const add = (meal: FoodMeal = mealForHour(new Date().getHours()), scan = false) => {
    haptic.select()
    router.push(`/nutrition/log?meal=${meal}&date=${day}${scan ? '&scan=1' : ''}`)
  }

  // An empty meal offers itself as it was yesterday; the meal of this hour, failing that, the food
  // most often had at this hour.
  const now = mealForHour(new Date().getHours())
  const yesterday = keptDay === today ? yesterdayKept : []
  const often = usual.find((f) => !counted.some((c) => c.name === f.name))
  const againFor = (meal: FoodMeal): Again | null => {
    if (!isToday) return null
    const like = yesterday.filter((f) => f.meal === meal)
    const foods = like.length ? like : meal === now && often ? [often] : []
    if (!foods.length) return null
    return { names: foods.map((f) => f.name), kcal: kcalOf(foods), busy: copying, run: () => { void copy.run(foods, meal, today) } }
  }

  const nothingYet = isToday && answered && !counted.length && !pending.length && !usual.length && !yesterday.length

  const header = (
    <View className="min-w-0 flex-row items-center self-center">
      <IconButton icon={ChevronLeft} size="md" onSky label={t('food.diary.previousDay')} onPress={() => move(-1)} />
      <DateInput value={day} onChange={setDay} maximumDate={new Date()}>
        <View className="min-h-11 justify-center px-1">
          <AppText variant="title" className="text-[24px] leading-[30px]" headingLevel={1}>{relativeDayLabel(day)}</AppText>
        </View>
      </DateInput>
      <IconButton icon={ChevronRight} size="md" onSky disabled={isToday} label={t('food.diary.nextDay')} onPress={() => move(1)} />
    </View>
  )

  // What is left can only be said of today, and of a target somebody chose.
  const counting = isToday && target !== undefined
  const figure = whole(counting ? Math.abs(left) : Math.round(eaten))
  const figureWords = !counting ? t('food.day.eaten') : t(left < 0 ? 'food.day.over' : 'food.day.left')
  const proteinTarget = goals.protein_target ?? 0
  const proteinLeft = proteinTarget - eatenProtein
  const protein = !isToday || !(proteinTarget > 0) ? t('food.day.protein', { grams: grams(eatenProtein) })
    : proteinLeft >= 0.5 ? t('food.day.proteinToGo', { grams: grams(proteinLeft) }) : t('food.day.proteinEnough', { grams: grams(eatenProtein) })

  const top = (
    <View className="gap-2">
      {error ? (
        <Notice
          alert
          icon={<CloudOff size={20} color={accent} />}
          title={t('food.diary.loadFailed')}
          text={[uiMessage(error), t('food.day.offlineHint')]}
          action={{ label: t('common.tryAgain'), onPress: () => { void reload() } }}
        />
      ) : null}
      {nothingYet ? (
        <View className="flex-row items-center gap-3 py-2">
          <Image source={MASCOT} accessible={false} alt="" style={{ width: small ? 96 : 124, height: small ? 96 : 124 }} resizeMode="contain" />
          <View className="min-w-0 flex-1 gap-1">
            <AppText variant="title" headingLevel={2} className="text-[25px] leading-[30px]">{t('food.day.emptyTitle')}</AppText>
            <AppText variant="caption" color="secondary">{t('food.day.emptyHint')}</AppText>
          </View>
        </View>
      ) : !answered ? (
        error ? null : <View className="gap-2 pt-1"><Skeleton width={180} height={66} /><Skeleton width={140} height={44} /></View>
      ) : (
        <Pressable
          testID="day-figure"
          accessibilityRole="button"
          accessibilityLabel={`${figure} ${figureWords}, ${protein}. ${t('food.day.numbers')}`}
          onPress={() => { haptic.select(); setNumbers(true) }}
          className={`flex-row items-center justify-between gap-2 rounded-2xl ${PRESS.row} ${interactive('hover:opacity-80')}`}
        >
          <View className="min-w-0 flex-1">
            <AppText variant="display" maxFontSizeMultiplier={1.3} {...ONE_LINE} className={small ? 'text-[54px] leading-[64px]' : 'text-[64px] leading-[68px]'} style={{ fontVariant: ['tabular-nums'] }}>{figure}</AppText>
            <AppText variant="bodySemibold" color="secondary">{figureWords}</AppText>
            <View className="min-h-8 flex-row items-center gap-1">
              <AppText variant="bodySemibold" color="secondary" className="shrink">{protein}</AppText>
              <ChevronRight size={17} color={colors.txSecondary} />
            </View>
          </View>
          {/* With no target there is nothing to fill: the figures stand alone. */}
          {target ? <DayBowl eaten={eaten} target={target} width={width < 340 ? 92 : small ? 108 : 132} /> : null}
        </Pressable>
      )}
    </View>
  )

  const meals = (
    <View>
      {!answered && !error ? (
        <View className="gap-3 pt-2">{MEALS.map((m) => <Skeleton key={m} width="100%" height={small ? 50 : 64} />)}</View>
      ) : MEALS.map((m) => {
        const mine = entries.filter((l) => l.meal === m)
        const mealCounted = counted.filter((f) => f.meal === m)
        return (
          <MealRow
            key={m}
            meal={m}
            entries={mine}
            pending={pending.filter((e) => e.payload.meal === m)}
            kcal={kcalOf(mealCounted)}
            open={open === m}
            small={small}
            again={againFor(m)}
            onToggle={() => { haptic.select(); setOpen((v) => (v === m ? null : m)) }}
            onAdd={() => add(m)}
            onEntry={openEntry}
            onPending={openPending}
            copying={copying}
            onCopy={isToday || !mealCounted.length ? undefined : () => { void copy.run(mealCounted.map(portionOf), m, today) }}
          />
        )
      })}
      {!isToday && (answered || error) && counted.length ? (
        <Button variant="ghost" icon={Copy} title={t('food.day.copyDay')} loading={copyDay.busy} disabled={copying} onPress={() => { void copyDay.run() }} />
      ) : null}
      {answered && target === undefined ? <Button variant="ghost" title={t('food.day.setTargets')} onPress={() => setTargets(true)} /> : null}
    </View>
  )

  const dock = (
    <View className="flex-row items-center gap-2.5">
      <Button size="pill" className="min-h-[60px] min-w-0 flex-1" title={t('food.day.addFood')} onPress={() => add()} />
      {cameraAvailable ? <RoundButton testID="food-scan" label={t('food.log.scanLabel')} icon={ScanBarcode} size={small ? 56 : 60} onPress={() => add(undefined, true)} /> : null}
    </View>
  )

  const actionError = copy.error ?? copyDay.error ?? favorites.error
  const entry = editing?.entry
  return (
    <Screen maxWidth={wide ? 'wide' : undefined} tallSky>
      <ScrollView
        style={scrollBleed}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 16 + (wide ? barInset : 0), gap: 8 }}
        refreshControl={<RefreshControl refreshing={pulling} tintColor={accent} colors={[accent]} onRefresh={() => { setPulling(true); void reload().finally(() => setPulling(false)) }} />}
      >
        {header}
        {wide ? (
          <View className="flex-row items-start gap-12">
            <View className="min-w-0 flex-1 gap-6">{top}{dock}</View>
            <View className="min-w-0 flex-1">{meals}</View>
          </View>
        ) : <>{top}{meals}</>}
      </ScrollView>
      {wide ? null : <View className="pb-2 pt-1" style={{ marginBottom: barInset }}>{dock}</View>}

      <DayNumbersSheet
        open={numbers}
        onClose={() => setNumbers(false)}
        title={relativeDayLabel(day)}
        eaten={eaten}
        target={target}
        foods={counted}
        onTargets={() => setTargets(true)}
        onOverTime={() => router.push('/nutrition/trends')}
      />
      <TargetsSheet open={targets} onClose={() => setTargets(false)} />
      <AmountSheet
        target={editing}
        onClose={() => setEditing(null)}
        star={editing ? {
          on: favorites.favoriteOf(entryResult(editing.food)) !== undefined,
          busy: favorites.isToggling(entryResult(editing.food)),
          toggle: () => { void favorites.toggle(entryResult(editing.food)) },
        } : undefined}
        remove={entry ? { label: t('food.entry.deleteLabel'), run: async () => { await removeFood(entry); await load(day) } }
          : editing?.pendingId ? { label: t('outbox.deleteFromPhone'), run: () => withdraw(editing.pendingId!) } : undefined}
        onSubmit={async (food, meal, on) => {
          if (entry) {
            await client.foodAPI.update(entry.id, { ...food, meal, ...onDay(entry, on, entryDay(entry)) })
            say({ kind: 'saved', count: 1 })
            await load(day)
          } else {
            await addFoods([food], { meal, day: on, replaces: editing?.pendingId })
          }
        }}
      />
      {actionError ? <Toast variant="error" icon={AlertCircle} title={actionError} className={wide ? '' : 'bottom-[80px]'} onDismiss={() => { copy.reset(); copyDay.reset(); favorites.setError(null) }} />
        : <FoodToast className={wide ? '' : 'bottom-[80px]'} />}
    </Screen>
  )
}
