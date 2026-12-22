import { useCallback, useEffect, useMemo, useState } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  entryToResult, formatBarcode, isNotFound, mealForHour, savedToResult, scaleServing, storedServingSize,
  todayStr, useAsyncAction, useFavorites, useTranslation, type FoodLog, type FoodMeal, type FoodPortion,
  type FoodSearchResult, type UiMessage, uiMessage,
} from '@lyftr/shared'
import {
  AppText, Button, ContentColumn, ErrorState, IconButton, interactive, Menu, SearchField, Sheet, SheetHead, SR_ONLY, Toast,
} from '../ui'
import { AlertCircle, ArrowLeft, ChevronDown, Clock, CloudOff, Pencil, Plus, ScanBarcode } from '../ui/icons'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { Sky } from '../ui/Sky'
import { BarcodeScanner, cameraAvailable } from '../nutrition/BarcodeScannerLoader'
import { BarcodeLookup } from '../nutrition/BarcodeLookup'
import { MEALS, mealLabel } from '../nutrition/nutritionMeta'
import { useTabBarInset } from '../shell/barLayout'
import { addFoods } from '../../lib/addFood'
import { haptic } from '../../lib/haptics'
import { client, useUsualFood } from '../../lib/lyftr'
import { useTheme } from '../../theme/useTheme'
import { AmountSheet, type AmountTarget } from './AmountSheet'
import { Chips } from './Chips'
import { FoodPickRow } from './FoodPickRow'
import { FoodContainer } from '../ui/FoodContainer'
import { FoodToast } from './FoodToast'
import { OwnFoodForm } from './OwnFoodForm'
import { kcalOf, served, whole } from './words'

const LISTS = ['often', 'favorites', 'yesterday', 'mine'] as const
type List = typeof LISTS[number]

const key = (f: { name: string; brand?: string }) => `${f.name.trim()}\n${(f.brand ?? '').trim()}`
const unique = (foods: FoodPortion[]) => [...new Map(foods.map((f) => [key(f), f] as const).reverse()).values()].reverse()
const portion = (r: FoodSearchResult) => scaleServing(r, 1) as FoodPortion
const NUMBER = /^\d{1,5}([.,]\d+)?$/
const BARCODE = /^\d{8,14}$/

export function AddFood() {
  const params = useLocalSearchParams<{ meal?: string; date?: string; edit?: string; pending?: string; scan?: string }>()
  // One sheet changes an entry, over the day it is on.
  if (params.edit) return <Redirect href={`/nutrition?entry=${params.edit}`} />
  if (params.pending) return <Redirect href={`/nutrition?pending=${params.pending}`} />
  const meal = MEALS.includes(params.meal as FoodMeal) ? (params.meal as FoodMeal) : mealForHour(new Date().getHours())
  return <Adding initialMeal={meal} day={params.date ?? todayStr()} scan={params.scan === '1' && cameraAvailable} />
}

function Adding({ initialMeal, day, scan }: { initialMeal: FoodMeal; day: string; scan: boolean }) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const barInset = useTabBarInset()
  const kept = useUsualFood()
  const favorites = useFavorites(client.savedFoodsAPI)
  const { setSavedFoods, savedFoods } = favorites
  useEffect(() => { setSavedFoods(kept.favorites) }, [kept.favorites, setSavedFoods])
  useEffect(() => { void useUsualFood.getState().sync(todayStr(), new Date().getHours()) }, [])

  const [meal, setMeal] = useState(initialMeal)
  const [chip, setChip] = useState<List>('often')
  const [query, setQuery] = useState('')
  const [tray, setTray] = useState<FoodPortion[]>([])
  const [sheet, setSheet] = useState<AmountTarget | null>(null)
  const [view, setView] = useState<'list' | 'scan' | 'own'>(scan ? 'scan' : 'list')
  const [ownStart, setOwnStart] = useState({ name: '', calories: '' })
  const [results, setResults] = useState<FoodSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [failed, setFailed] = useState<'busy' | 'offline' | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const [lookup, setLookup] = useState<{ code: string; error: UiMessage | null } | null>(null)
  const [unknown, setUnknown] = useState<string | null>(null)

  const toList = () => setView('list')
  const term = query.trim()
  const isNumber = NUMBER.test(term)
  const isCode = BARCODE.test(term)

  useEffect(() => {
    setResults([])
    setFailed(null)
    if (!term || NUMBER.test(term) || BARCODE.test(term)) { setSearching(false); return }
    let stale = false
    setSearching(true)
    const timer = setTimeout(() => {
      client.foodAPI.search(term)
        .then((r) => { if (!stale) setResults(r ?? []) })
        .catch((err) => { if (!stale) setFailed(err?.response?.status === 429 ? 'busy' : 'offline') })
        .finally(() => { if (!stale) setSearching(false) })
    }, 300)
    return () => { stale = true; clearTimeout(timer) }
  }, [term])

  const lists = useMemo<Record<List, FoodPortion[]>>(() => {
    // A favourite is kept per serving; it is taken with the amount last had, when there is one.
    const last = unique([...kept.usual, ...kept.yesterday, ...kept.own])
    const starred = savedFoods.map((s) => last.find((f) => key(f) === key(s)) ?? portion(savedToResult(s)))
    return { often: kept.usual, favorites: starred, yesterday: kept.date === todayStr() ? kept.yesterday : [], mine: kept.own }
  }, [kept.usual, kept.yesterday, kept.own, kept.date, savedFoods])
  const had = useMemo(() => {
    const all = unique([...lists.often, ...lists.yesterday, ...lists.mine, ...lists.favorites])
    const q = term.toLocaleLowerCase()
    return q ? all.filter((f) => `${f.name} ${f.brand ?? ''}`.toLocaleLowerCase().includes(q)) : []
  }, [lists, term])
  // A product nobody entered figures for comes last: the sort keeps the rest as the search ranked it.
  const found = results.map((r) => ({ result: r, food: had.find((f) => key(f) === key(r)) ?? portion(r) }))
    .filter(({ food }) => !had.includes(food))
    .sort((a, b) => Number(!!a.result.no_numbers) - Number(!!b.result.no_numbers))

  const done = () => (router.canGoBack() ? router.back() : router.replace('/nutrition'))
  const add = useAsyncAction(async (foods: FoodPortion[], into: FoodMeal, on: string, own?: boolean) => {
    const refused = await addFoods(foods, { meal: into, day: on, own })
    // What was kept leaves the tray, so Add sends only the others again.
    if (refused.length) setTray(refused)
    else done()
  }, t('common.saveFailed'))

  const taken = (f: FoodPortion) => tray.some((x) => key(x) === key(f))
  const toggle = (f: FoodPortion) => {
    haptic.select()
    setTray((all) => (taken(f) ? all.filter((x) => key(x) !== key(f)) : [...all, f]))
  }
  const open = useCallback((food: FoodPortion, note?: string) => {
    haptic.select()
    setSheet({ food, meal, day, editing: false, note })
  }, [meal, day])

  // The search index answers per 100 g with no serving: a packet is read again in full before it is
  // taken or opened (#171).
  const withResult = async (result: FoodSearchResult, food: FoodPortion, then: (f: FoodPortion, note?: string) => void) => {
    if (result.no_numbers) { write(food.name); return }
    if (result.source !== 'off' || !result.barcode || had.includes(food)) { then(food); return }
    setReading(result.barcode)
    try {
      const product = await client.foodAPI.barcode(result.barcode)
      if (product.no_numbers) write(product.name)
      else then(portion(product))
    } catch (err) {
      // Still real figures, but say which: per 100 g is what reads wrong.
      open(food, t('food.log.staleServing', { note: uiMessage({ key: 'food.log.rereadFailed', cause: err }), serving: food.serving_size }))
    } finally {
      setReading(null)
    }
  }

  const lookUp = async (code: string) => {
    toList()
    setUnknown(null)
    setLookup({ code, error: null })
    try {
      const product = await client.foodAPI.barcode(code)
      if (product.no_numbers) write(product.name)
      else open(portion(product))
      setLookup(null)
    } catch (err) {
      // Only a 404 means the product is not there; anything else is no answer.
      if (isNotFound(err)) { setLookup(null); setUnknown(code) }
      else setLookup({ code, error: { key: 'food.log.lookupFailedHint', cause: err } })
    }
  }
  const write = (name = '', calories = '') => {
    setUnknown(null)
    setLookup(null)
    setOwnStart({ name, calories })
    setView('own')
  }
  const startScan = () => { haptic.select(); setUnknown(null); setView('scan') }

  if (view === 'own') {
    return <OwnFoodForm name={ownStart.name} calories={ownStart.calories} onBack={() => toList()} onAdd={async (food) => { await addFoods([food], { meal, day, own: true }); done() }} />
  }

  const row = (food: FoodPortion, k: string, onOpen = () => open(food), onTake = () => toggle(food), busy = false, noNumbers = false) => (
    <FoodPickRow key={k} food={food} taken={taken(food)} busy={busy} noNumbers={noNumbers} onOpen={onOpen} onTake={onTake} />
  )
  const action = (icon: typeof Plus, title: string, sub: string | null, onPress: () => void) => {
    const IconFor = icon
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        disabled={add.busy}
        className={`min-h-[60px] flex-row items-center gap-3 rounded-xl ${interactive('hover:bg-surface-muted')} active:opacity-60`}
      >
        <View className="h-12 w-12 items-center justify-center rounded-2xl bg-surface-muted"><IconFor size={20} color={accent} /></View>
        <View className="min-w-0 flex-1">
          <AppText variant="subheading">{title}</AppText>
          {sub ? <AppText variant="caption">{sub}</AppText> : null}
        </View>
      </Pressable>
    )
  }
  const notice = (icon: typeof Plus, title: string, body: string, act?: { title: string; onPress: () => void }) => {
    const IconFor = icon
    return (
      <View role="alert" className="flex-row items-center gap-3 rounded-[20px] border border-surface-border bg-surface-raised py-2 pl-4 pr-1">
        <IconFor size={20} color={accent} />
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{title}</AppText>
          <AppText variant="caption">{body}</AppText>
        </View>
        {act ? <Button size="sm" variant="ghost" title={act.title} onPress={act.onPress} /> : null}
      </View>
    )
  }
  const star = sheet ? entryToResult(sheet.food as FoodLog) : null
  const own = sheet ? kept.own.find((f) => key(f) === key(sheet.food)) : undefined
  const actionError = add.error ?? favorites.error

  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top']}>
      <Sky page />
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <KeyboardAvoid>
          {/* The search field is the page's title to the eye; this is its name. */}
          <AppText variant="title" headingLevel={1} style={SR_ONLY}>{t('food.day.addFood')}</AppText>
          <View className="flex-row items-center justify-between gap-2 py-1">
            <IconButton icon={ArrowLeft} size="md" onSky label={t('common.goBack')} onPress={done} />
            <Menu
              label={t('food.add.toMeal', { meal: mealLabel(meal) })}
              title={t('food.entry.meal')}
              className="min-h-11 flex-row items-center justify-center gap-1 px-2"
              align="end"
              items={MEALS.map((m) => ({ label: mealLabel(m), onSelect: () => setMeal(m) }))}
            >
              <View className="flex-row items-center gap-1">
                <AppText variant="bodySemibold">{t('food.add.toMeal', { meal: mealLabel(meal) })}</AppText>
                <ChevronDown size={16} color={colors.txPrimary} />
              </View>
            </Menu>
          </View>
          <View className="flex-row items-center gap-2">
            <View className="min-w-0 flex-1">
              <SearchField
                autoFocus={!scan}
                autoComplete={Platform.OS === 'web' ? 'off' : undefined}
                loading={searching}
                placeholder={t('food.add.placeholder')}
                value={query}
                onChangeText={(v) => { setQuery(v); if (lookup?.error) setLookup(null) }}
              />
            </View>
            {cameraAvailable ? <IconButton icon={ScanBarcode} size="lg" variant="secondary" label={t('food.log.scanLabel')} onPress={startScan} disabled={!!lookup && !lookup.error} /> : null}
          </View>
          {!term ? <Chips options={LISTS.map((l) => ({ value: l, label: t(`food.add.list.${l}`) }))} value={chip} onChange={setChip} /> : null}
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingTop: 4, paddingBottom: 16, gap: 2 }}
          >
            {lookup && !lookup.error ? <BarcodeLookup code={lookup.code} /> : lookup?.error ? (
              <ErrorState
                title={t('food.log.lookupFailed')}
                message={uiMessage(lookup.error)}
                onRetry={() => { void lookUp(lookup.code) }}
                secondary={<Button title={t('food.log.enterManually')} variant="secondary" onPress={() => write()} />}
              />
            ) : !term ? (
              <>
                {lists[chip].map((f, i) => row(f, `${key(f)}${i}`))}
                {!lists[chip].length ? <AppText variant="body" color="secondary" className="py-6 text-center">{t(`food.add.empty.${chip}`)}</AppText> : null}
                {chip === 'mine' ? action(Pencil, t('food.add.writeOne'), t('food.add.writeHint'), () => write()) : null}
              </>
            ) : isCode || isNumber ? (
              <>
                {isCode ? action(ScanBarcode, t('food.add.lookUp', { code: formatBarcode(term) }), null, () => { void lookUp(term) }) : null}
                {isNumber ? action(Plus, t('food.add.quick', { kcal: whole(Number(term.replace(',', '.'))) }), t('food.log.noMacroBreakdown'), () => {
                  const kcal = Number(term.replace(',', '.'))
                  void add.run([{ name: `${kcal} kcal`, calories: kcal, protein: 0, carbs: 0, fat: 0, fiber: 0, servings: 1, serving_size: storedServingSize() }], meal, day)
                }) : null}
                {isNumber ? action(Pencil, t('food.add.writeProperly'), t('food.add.writeHint'), () => write('', term.replace(',', '.'))) : null}
              </>
            ) : (
              <>
                {had.length ? <AppText variant="caption" className="pt-2">{t('food.add.hadThese')}</AppText> : null}
                {had.map((f, i) => row(f, `had${key(f)}${i}`))}
                {found.length ? <AppText variant="caption" className="pt-2">{t('food.add.everything')}</AppText> : null}
                {found.map(({ result, food }, i) => row(
                  food, `${result.barcode}${key(food)}${i}`,
                  () => { void withResult(result, food, open) },
                  () => { if (taken(food)) toggle(food); else void withResult(result, food, toggle) },
                  !!reading && reading === result.barcode,
                  result.no_numbers,
                ))}
                {searching ? <AppText variant="body" color="secondary" className="py-4 text-center">{t('food.log.search.searching')}</AppText> : null}
                {failed === 'busy' ? notice(Clock, t('food.add.busy'), t('food.add.busyHint'), { title: t('food.add.write'), onPress: () => write(term) }) : null}
                {failed === 'offline' ? notice(CloudOff, t('food.add.noSearch'), t('food.add.noSearchHint'), { title: t('food.add.write'), onPress: () => write(term) }) : null}
                {!searching && !failed && !results.length ? (
                  <>
                    {action(Pencil, t('food.add.writeDown', { name: term }), had.length ? null : t('food.add.nothingFound'), () => write(term))}
                    {cameraAvailable ? action(ScanBarcode, t('food.add.scanPacket'), null, startScan) : null}
                  </>
                ) : null}
              </>
            )}
          </ScrollView>
          {tray.length ? (
            <View className="flex-row items-center gap-3 py-2">
              <View className="flex-row items-end" style={{ borderBottomWidth: 7, borderColor: '#3D58A6' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
                {tray.slice(-3).map((f) => <FoodContainer key={key(f)} food={served(f)} fit={36} letterOf={f.name} />)}
              </View>
              <Button
                size="pill"
                className="min-w-0 flex-1"
                title={t('food.add.addSome', { count: tray.length, kcal: whole(kcalOf(tray)) })}
                loading={add.busy}
                onPress={() => { void add.run(tray, meal, day) }}
              />
            </View>
          ) : null}
        </KeyboardAvoid>
        <View style={{ height: barInset }} />
      </ContentColumn>

      {view === 'scan' ? <BarcodeScanner onResult={(code) => { void lookUp(code) }} onClose={() => toList()} /> : null}
      <Sheet open={unknown !== null} onClose={() => setUnknown(null)}>
        <SheetHead title={t('food.add.unknownTitle')} sub={formatBarcode(unknown ?? '')} onClose={() => setUnknown(null)} />
        <View className="gap-2 px-[22px]">
          <Button size="pill" title={t('food.add.typeLabel')} onPress={() => write()} />
          {cameraAvailable ? <Button variant="ghost" title={t('food.add.scanAgain')} onPress={startScan} /> : null}
        </View>
      </Sheet>
      <AmountSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSubmit={async (food, into, on) => { await addFoods([food], { meal: into, day: on }); done() }}
        star={star ? { on: favorites.favoriteOf(star) !== undefined, busy: favorites.isToggling(star), toggle: () => { void favorites.toggle(star).then(() => useUsualFood.getState().sync(todayStr(), new Date().getHours())) } } : undefined}
        remove={own ? {
          label: t('food.add.forget', { name: own.name }),
          run: async () => {
            await client.foodAPI.deleteOwn(own.id)
            kept.change({ own: kept.own.filter((f) => f.id !== own.id) })
          },
        } : undefined}
      />
      {actionError ? <Toast variant="error" icon={AlertCircle} title={actionError} onDismiss={() => { add.reset(); favorites.setError(null) }} /> : <FoodToast />}
    </SafeAreaView>
  )
}
