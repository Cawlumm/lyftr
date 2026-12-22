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
import { AlertCircle, ChevronLeft, ChevronRight, CloudOff, ChartLine, Copy, Plus, ScanBarcode, Search } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { PendingLogRow } from '../uploads/PendingLogRow'
import { MEALS, mealLabel } from '../nutrition/nutritionMeta'
import { cameraAvailable } from '../nutrition/BarcodeScannerLoader'
import { useTabBarInset } from '../shell/barLayout'
import { addFoods, onDay, removeFood, say, useFoodNotice, withdraw } from '../../lib/addFood'
import { haptic } from '../../lib/haptics'
import { client, useAuthStore, useLogOutbox, useServerStore, useSettingsStore, useUsualFood } from '../../lib/lyftr'
import { pendingAsFoodLog, useLogUploads } from '../../lib/pendingUploads'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useTheme } from '../../theme/useTheme'
import { AmountSheet, type AmountTarget } from './AmountSheet'
import { DayBowl } from './DayBowl'
import { FoodContainer } from '../ui/FoodContainer'
import { MealThing } from './MealThing'
import { FoodToast } from './FoodToast'
import { TargetsSheet } from './TargetsSheet'
import { amountText, kcalOf, portionLine, served, whole } from './words'

const BOARD = '#3D58A6'
const MASCOT = require('../../../assets/brand/mascot-buddy.webp')

const MACROS = [{ k: 'protein', target: 'protein_target' }, { k: 'carbs', target: 'carb_target' }, { k: 'fat', target: 'fat_target' }] as const

type Editing = AmountTarget & { entry?: FoodLog; pendingId?: string }
const entryResult = (f: FoodPortion) => entryToResult(f as FoodLog)

// The day: what is left, the table with a thing for each meal, and what was eaten.
export function FoodDay() {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const { width } = useWindowDimensions()
  const params = useLocalSearchParams<{ entry?: string; pending?: string }>()
  const settings = useSettingsStore((s) => s.settings)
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
  const [editing, setEditing] = useState<Editing | null>(null)
  const request = useRef(0)
  const today = todayStr()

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

  // A link to one entry (/nutrition/7, or "edit and retry") opens its sheet over its day.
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
    } else return
    router.setParams({ entry: undefined, pending: undefined })
  }, [params.entry, params.pending, openEntry, openPending])

  const copy = useAsyncAction(async (foods: FoodPortion[], meal: FoodMeal, on: string) => {
    await addFoods(foods, { meal, day: on })
    await load(day)
  }, t('common.saveFailed'))
  const copyDay = useAsyncAction(async () => {
    for (const meal of MEALS) {
      const foods = logs.filter((l) => l.meal === meal).map(portionOf)
      if (foods.length) await addFoods(foods, { meal, day: today })
    }
    useFoodNotice.getState().clear()
    say({ kind: 'added', count: logs.length })
    setDay(today)
  }, t('common.saveFailed'))

  const entries = answered ? logs : []
  const counted = [
    ...entries,
    ...pending.filter((e) => e.state === 'pending').map(pendingAsFoodLog),
  ]
  const eaten = kcalOf(counted)
  const sum = (k: 'protein' | 'carbs' | 'fat') => counted.reduce((n, f) => n + (f[k] || 0), 0)
  const target = settings.calorie_target || 2000
  const left = Math.round(target - eaten)
  const isToday = day === today
  const move = (by: number) => { haptic.select(); setDay(dateToDay(addDays(dayToLocalDate(day), by))) }
  const add = (meal: FoodMeal = mealForHour(new Date().getHours()), scan = false) => {
    haptic.select()
    router.push(`/nutrition/log?meal=${meal}&date=${day}${scan ? '&scan=1' : ''}`)
  }

  // The meal that fits the hour and is not written down yet, as it was yesterday; otherwise the food
  // most often had at this hour.
  const now = mealForHour(new Date().getHours())
  const yesterday = keptDay === today ? yesterdayKept : []
  const likeMeal = yesterday.filter((f) => f.meal === now)
  const often = usual.find((f) => !counted.some((c) => c.name === f.name))
  const offer = !isToday ? null
    : likeMeal.length && !counted.some((c) => c.meal === now)
      ? { foods: likeMeal, title: t(`food.day.like.${now}`), sub: t('food.add.line', { amount: likeMeal.map((f) => f.name).join(', '), kcal: whole(kcalOf(likeMeal)) }) }
      : often ? { foods: [often], title: often.name, sub: portionLine(often) } : null

  const nothingYet = isToday && answered && !counted.length && !pending.length && !usual.length && !yesterday.length

  const header = (
    <View className="flex-row items-center justify-between gap-2">
      <View className="min-w-0 flex-row items-center">
        <IconButton icon={ChevronLeft} size="md" onSky label={t('food.diary.previousDay')} onPress={() => move(-1)} />
        <DateInput value={day} onChange={setDay} maximumDate={new Date()}>
          <View className="min-h-11 justify-center px-1">
            <AppText variant="title" className="text-[24px] leading-[30px]" headingLevel={1}>{relativeDayLabel(day)}</AppText>
          </View>
        </DateInput>
        <IconButton icon={ChevronRight} size="md" label={t('food.diary.nextDay')} disabled={isToday} onPress={() => move(1)} />
      </View>
      <IconButton icon={ChartLine} size="md" label={t('food.day.overTime')} onPress={() => router.push('/nutrition/trends')} />
    </View>
  )

  const figure = isToday ? Math.abs(left) : Math.round(eaten)
  const figureWords = !isToday ? t('food.day.eaten')
    : t(left < 0 ? 'food.day.over' : 'food.day.left', { target: whole(target) })
  const top = (
    <View className="gap-3">
      {error ? (
        <View role="alert" className="flex-row items-center gap-3 rounded-[20px] border border-surface-border bg-surface-raised py-2 pl-4 pr-1">
          <CloudOff size={20} color={accent} />
          <View className="min-w-0 flex-1">
            <AppText variant="bodySemibold">{t('food.diary.loadFailed')}</AppText>
            <AppText variant="caption">{uiMessage(error)}</AppText>
            <AppText variant="caption">{t('food.day.offlineHint')}</AppText>
          </View>
          <Button size="sm" variant="ghost" title={t('common.tryAgain')} onPress={() => { void reload() }} />
        </View>
      ) : null}
      {nothingYet ? (
        <View className="items-center gap-2 py-4">
          <Image source={MASCOT} accessible={false} alt="" style={{ width: 140, height: 140 }} resizeMode="contain" />
          <AppText variant="title" className="text-center">{t('food.day.emptyTitle')}</AppText>
          <AppText variant="body" color="secondary" className="text-center">{t('food.day.emptyHint')}</AppText>
          <Button variant="ghost" title={t('food.day.setTargets')} onPress={() => setTargets(true)} />
        </View>
      ) : !answered ? (
        error ? null : <View className="gap-3"><Skeleton width={180} height={60} /><Skeleton width="100%" height={90} /><Skeleton width="100%" height={40} /></View>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${whole(figure)} ${figureWords}. ${t('food.day.targets')}`}
            onPress={() => { haptic.select(); setTargets(true) }}
            className={`flex-row items-center justify-between gap-2 rounded-2xl ${PRESS.row} ${interactive('hover:opacity-80')}`}
          >
            <View className="min-w-0 flex-1">
              <AppText variant="display" maxFontSizeMultiplier={1.3} className="text-[64px] leading-[68px]" style={{ fontVariant: ['tabular-nums'] }}>{whole(figure)}</AppText>
              <AppText variant="bodySemibold" color="secondary">{figureWords}</AppText>
            </View>
            <DayBowl eaten={eaten} target={target} width={width < 380 ? 100 : 128} />
          </Pressable>
          <View>
            <View className="flex-row items-end justify-between">
              {MEALS.map((m) => {
                const kcal = kcalOf(counted.filter((f) => f.meal === m))
                const has = counted.some((f) => f.meal === m)
                return (
                  <Pressable
                    key={m}
                    accessibilityRole="button"
                    accessibilityLabel={t(has ? 'food.day.mealEaten' : 'food.day.mealOpen', { meal: mealLabel(m), kcal: whole(kcal) })}
                    onPress={() => add(m)}
                    className={`min-h-11 flex-1 items-center rounded-xl ${PRESS.control}`}
                  >
                    <View className="h-[64px] items-center justify-end">
                      <View style={{ opacity: has ? 1 : 0.35 }}>
                        <MealThing meal={m} scale={(has ? 0.78 + 0.22 * Math.min(1, kcal / 700) : 1) * (width < 380 ? 0.88 : 1)} />
                      </View>
                      {has ? null : (
                        <View className="absolute bottom-3 h-8 w-8 items-center justify-center rounded-full bg-cta">
                          <Plus size={18} color={colors.ctaInk} />
                        </View>
                      )}
                    </View>
                  </Pressable>
                )
              })}
            </View>
            <View style={{ height: 9, borderRadius: 5, backgroundColor: BOARD }} />
            <View className="flex-row pt-1.5" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
              {MEALS.map((m) => {
                const has = counted.some((f) => f.meal === m)
                return (
                  <View key={m} className="flex-1 items-center">
                    <AppText variant="label" maxFontSizeMultiplier={1.3} numberOfLines={1} color="primary">{mealLabel(m)}</AppText>
                    <AppText variant="caption" maxFontSizeMultiplier={1.3}>{has ? whole(kcalOf(counted.filter((f) => f.meal === m))) : t('food.day.add')}</AppText>
                  </View>
                )
              })}
            </View>
          </View>
          <View className="flex-row flex-wrap gap-x-4 gap-y-2">
            {MACROS.map(({ k, target: of }) => { const goal = settings[of]; return (
              <View key={k} accessible className="min-w-[88px] flex-1 gap-1">
                <View className="h-[7px] overflow-hidden rounded-full bg-surface-muted">
                  <View style={{ height: 7, borderRadius: 4, width: `${goal ? Math.min(100, (sum(k) / goal) * 100) : 0}%`, backgroundColor: colors.series }} />
                </View>
                <AppText variant="caption">{t(`food.macro.${k}`)}</AppText>
                <AppText variant="caption">
                  <AppText variant="subheading" className="text-[15px]">{whole(sum(k))}</AppText>{` / ${whole(goal)} g`}
                </AppText>
              </View>
            ) })}
          </View>
        </>
      )}
      {offer ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('food.day.addOne', { name: offer.title })}. ${offer.sub}`}
          accessibilityState={{ busy: copy.busy }}
          disabled={copy.busy}
          onPress={() => { void copy.run(offer.foods, now, today) }}
          className={`min-h-[60px] flex-row items-center gap-3 rounded-[20px] bg-surface-muted px-3.5 py-2 ${PRESS.row} ${interactive('hover:opacity-80')}`}
        >
          {/* A meal stands as its own thing; one food as what it is served in. */}
          {offer.foods.length > 1 ? <MealThing meal={now} scale={0.62} />
            : <FoodContainer food={served(offer.foods[0])} fit={46} letterOf={offer.foods[0].name} />}
          <View className="min-w-0 flex-1">
            <AppText variant="subheading">{offer.title}</AppText>
            <AppText variant="caption" numberOfLines={2}>{offer.sub}</AppText>
          </View>
          <Plus size={26} color={colors.teal} />
        </Pressable>
      ) : null}
      {!isToday && entries.length ? (
        <Button variant="ghost" icon={Copy} title={t('food.day.copyDay')} loading={copyDay.busy} onPress={() => { void copyDay.run() }} />
      ) : null}
    </View>
  )

  const list = (
    <View className="gap-1">
      {MEALS.map((m) => {
        const mine = entries.filter((l) => l.meal === m)
        const waiting = pending.filter((e) => e.payload.meal === m)
        if (!mine.length && !waiting.length) return null
        return (
          <View key={m} className="pt-3">
            <View className="min-h-11 flex-row items-center gap-2">
              <AppText variant="heading" headingLevel={2} className="flex-1">{mealLabel(m)}</AppText>
              <AppText variant="caption">{whole(kcalOf(counted.filter((f) => f.meal === m)))}</AppText>
              {!isToday && mine.length ? (
                <IconButton icon={Copy} size="md" label={t('food.day.copyMeal', { meal: mealLabel(m) })} onPress={() => { void copy.run(mine.map(portionOf), m, today) }} />
              ) : null}
            </View>
            {waiting.map((e) => <PendingLogRow key={e.client_id} entry={e} onEdit={(x) => openPending(x.client_id)} />)}
            {mine.map((l) => (
              <Pressable
                key={l.id}
                testID="food-entry"
                accessibilityRole="button"
                accessibilityLabel={`${l.name}, ${amountText(l)}, ${t('food.macro.kcal', { n: whole(l.calories) })}`}
                onPress={() => openEntry(l)}
                className={`min-h-[52px] flex-row items-center gap-3 rounded-xl py-1.5 ${PRESS.row} ${interactive('hover:bg-surface-muted', { inset: true })}`}
              >
                <AppText variant="bodySemibold" className="min-w-0 flex-1">
                  {l.name}<AppText variant="caption">{`  ${amountText(l)}`}</AppText>
                </AppText>
                <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{whole(l.calories)}</AppText>
              </Pressable>
            ))}
          </View>
        )
      })}
    </View>
  )

  const dock = (
    <View className="flex-row items-center gap-2">
      <Pressable
        accessibilityRole="button"
        onPress={() => add()}
        className={`min-h-14 flex-1 flex-row items-center gap-3 rounded-full border border-surface-border bg-surface-raised px-5 ${PRESS.control} ${interactive('hover:bg-surface-muted')}`}
      >
        <Search size={20} color={colors.txSecondary} />
        <AppText variant="body" color="secondary">{t('food.day.addFood')}</AppText>
      </Pressable>
      {cameraAvailable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('food.log.scanLabel')}
          onPress={() => add(undefined, true)}
          className={`h-14 w-14 items-center justify-center rounded-full bg-cta ${PRESS.control}`}
        >
          <ScanBarcode size={22} color={colors.ctaInk} />
        </Pressable>
      ) : null}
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
            <View className="min-w-0 flex-1">{top}</View>
            <View className="min-w-0 flex-1">{dock}{list}</View>
          </View>
        ) : <>{top}{list}</>}
      </ScrollView>
      {wide ? null : <View className="pb-2 pt-1" style={{ marginBottom: barInset }}>{dock}</View>}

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
      {actionError ? <Toast variant="error" icon={AlertCircle} title={actionError} className={wide ? '' : 'bottom-[76px]'} onDismiss={() => { copy.reset(); copyDay.reset(); favorites.setError(null) }} />
        : <FoodToast className={wide ? '' : 'bottom-[76px]'} />}
    </Screen>
  )
}
