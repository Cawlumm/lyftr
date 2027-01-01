import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, View, type TextInputInstance } from 'react-native'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  apiErrorMessage, entryToResult, formatBarcode, isBarcode, isNotFound, MAX_BARCODE, mealForHour, sameCode, savedToResult, scaleServing, storedServingSize,
  todayStr, useFavorites, useTranslation, type FoodLog, type FoodMeal, type FoodPortion, type FoodSearchResult,
  type UiMessage, uiMessage,
} from '@lyftr/shared'
import {
  AppText, BackButton, Button, ContentColumn, ErrorState, IconButton, interactive, Menu, PageHeader, SearchField, SegmentedControl, Sheet, SheetHead, SR_ONLY,
  Toast,
} from '../ui'
import { AlertCircle, ChevronDown, ChevronRight, Clock, CloudOff, Pencil, Plus, ScanBarcode, Search } from '../ui/icons'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { Sky } from '../ui/Sky'
import { Notice } from '../ui/Notice'
import { BarcodeScanner, cameraAvailable } from '../nutrition/BarcodeScannerLoader'
import { BarcodeLookup } from '../nutrition/BarcodeLookup'
import { MEALS, mealLabel } from '../nutrition/nutritionMeta'
import { useTabBarInset } from '../shell/barLayout'
import { keepFood, say, useFoodNotice } from '../../lib/addFood'
import { haptic } from '../../lib/haptics'
import { client, useUsualFood } from '../../lib/lyftr'
import { useOnPhone } from '../../lib/onPhone'
import { noteScan, openPro, scannedToday, useScansLeft } from '../../shop/free'
import { useTheme } from '../../theme/useTheme'
import { AmountSheet, type AmountTarget } from './AmountSheet'
import { FoodPickRow } from './FoodPickRow'
import { FoodToast } from './FoodToast'
import { OwnFoodForm } from './OwnFoodForm'
import { PhotoCredit } from './PhotoCredit'
import { ScansUsedSheet } from './ScansUsedSheet'
import { kcalOf, whole } from './words'

const LISTS = ['favorites', 'yesterday', 'mine'] as const
type List = typeof LISTS[number]

const key = (f: { name: string; brand?: string }) => `${f.name.trim()}\n${(f.brand ?? '').trim()}`
// The first of each food, in the order given.
const unique = (foods: FoodPortion[]) => {
  const seen = new Set<string>()
  return foods.filter((f) => !seen.has(key(f)) && !!seen.add(key(f)))
}
// One row's food, for the tick: two of one name with other figures are two foods.
const mark = (f: FoodPortion) => [key(f), f.barcode ?? '', f.serving_size ?? '', f.calories, f.protein, f.carbs, f.fat].join('\n')
const portion = (r: FoodSearchResult) => scaleServing(r, 1) as FoodPortion
// A packet held as the search row's 100 g (the plus takes that): its serving is not known yet.
const servingUnread = (f: FoodPortion) => !!f.barcode && f.serving_quantity === 100 && /^100 (g|ml)$/.test(f.serving_size ?? '')
const NUMBER = /^\d{1,5}([.,]\d+)?$/

/** What was written down on this visit, so it can be taken back. */
interface Added {
  key: string
  meal: FoodMeal
  calories: number
  name: string
  queued: boolean
  undo: () => Promise<void>
}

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
  const [chip, setChip] = useState<List>('favorites')
  const [query, setQuery] = useState('')
  const [added, setAdded] = useState<Added[]>([])
  const addedNow = useRef<Added[]>([])
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])
  const [busy, setBusy] = useState<string[]>([])
  const busyNow = useRef(new Set<string>())
  const [addError, setAddError] = useState<{ cause: unknown } | null>(null)
  const notice = useFoodNotice((s) => s.notice)
  const [sheet, setSheet] = useState<AmountTarget | null>(null)
  const [view, setView] = useState<'list' | 'all' | 'scan' | 'own'>(scan ? 'scan' : 'list')
  // Where the scanner and the form go back to.
  const back = useRef<'list' | 'all'>('list')
  const [ownStart, setOwnStart] = useState({ name: '', calories: '' })
  const [results, setResults] = useState<FoodSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [failed, setFailed] = useState<'busy' | 'offline' | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const [lookup, setLookup] = useState<{ code: string; error: UiMessage | null } | null>(null)
  const [unknown, setUnknown] = useState<string | null>(null)

  const toList = () => setView(back.current)
  const scansLeft = useScansLeft()
  const [scansUsed, setScansUsed] = useState(false)
  // Opened with the scanner, before it was known that none is left.
  useEffect(() => {
    if (view !== 'scan' || scansLeft !== 0) return
    setView(back.current)
    setScansUsed(true)
  }, [view, scansLeft])
  // The search field takes the number under the bars, for a packet that is not scanned.
  const [byNumber, setByNumber] = useState(false)
  const field = useRef<TextInputInstance>(null)
  const typeNumber = () => {
    back.current = 'list'
    setView('list')
    setLookup(null)
    setAsked(null)
    setQuery('')
    setByNumber(true)
  }
  const toWords = () => { setByNumber(false); setQuery('') }
  useEffect(() => {
    if (!byNumber) return
    // Once the scanner has slid away: its window takes a keyboard that comes earlier down with it.
    const timer = setTimeout(() => field.current?.focus(), 450)
    return () => clearTimeout(timer)
  }, [byNumber])
  const term = query.trim()
  const isNumber = !byNumber && NUMBER.test(term)
  const isCode = isBarcode(term)
  // On the phone the outside database is asked when the person says so, never while typing.
  const onPhone = useOnPhone()
  const [asked, setAsked] = useState<{ q: string } | null>(null)
  const waiting = onPhone && asked?.q !== term
  const ask = () => { if (term && !isNumber && !isCode) setAsked({ q: term }) }

  useEffect(() => {
    setResults([])
    setFailed(null)
    if (!term || byNumber || NUMBER.test(term) || isBarcode(term) || waiting) { setSearching(false); return }
    let stale = false
    setSearching(true)
    const timer = setTimeout(() => {
      client.foodAPI.search(term)
        .then((r) => { if (!stale) setResults(r ?? []) })
        .catch((err) => { if (!stale) setFailed(err?.response?.status === 429 ? 'busy' : 'offline') })
        .finally(() => { if (!stale) setSearching(false) })
    }, onPhone ? 0 : 300)
    return () => { stale = true; clearTimeout(timer) }
  }, [term, asked, waiting, onPhone, byNumber])

  const lists = useMemo<Record<List, FoodPortion[]>>(() => {
    // A favourite is kept per serving; it is taken with the amount last had, when there is one.
    const last = unique([...kept.usual, ...kept.yesterday, ...kept.own])
    const starred = savedFoods.map((s) => last.find((f) => key(f) === key(s)) ?? portion(savedToResult(s)))
    return { favorites: starred, yesterday: kept.date === todayStr() ? kept.yesterday : [], mine: kept.own }
  }, [kept.usual, kept.yesterday, kept.own, kept.date, savedFoods])
  // What is usually had, this meal's first.
  const usual = useMemo(() => unique([
    ...kept.usual.filter((f) => f.meal === meal), ...lists.yesterday.filter((f) => f.meal === meal), ...kept.usual,
  ]), [kept.usual, lists.yesterday, meal])
  const had = useMemo(() => {
    const all = unique([...usual, ...lists.yesterday, ...lists.mine, ...lists.favorites])
    const q = term.toLocaleLowerCase()
    return q ? all.filter((f) => `${f.name} ${f.brand ?? ''}`.toLocaleLowerCase().includes(q)) : []
  }, [usual, lists, term])
  // A product nobody entered figures for comes last: the sort keeps the rest as the search ranked it.
  const found = results.map((r) => ({ result: r, food: had.find((f) => key(f) === key(r)) ?? portion(r) }))
    .filter(({ food }) => !had.includes(food))
    .sort((a, b) => Number(!!a.result.no_numbers) - Number(!!b.result.no_numbers))

  const done = () => (router.canGoBack() ? router.back() : router.replace('/nutrition'))
  const commit = (next: Added[]) => {
    addedNow.current = next
    setAdded(next)
  }
  // One notice and one Undo over all of this visit, wherever it is left from.
  const report = (all: Added[]) => {
    if (!all.length) { useFoodNotice.getState().clear(); return }
    say({
      kind: 'added', count: all.length, name: all.length === 1 ? all[0].name : undefined,
      meal: all.every((a) => a.meal === all[0].meal) ? all[0].meal : undefined,
      queued: all.some((a) => a.queued),
      undo: async () => {
        await Promise.all(all.map((a) => a.undo()))
        commit([])
      },
    })
  }
  const held = async (k: string, run: () => Promise<void>) => {
    if (busyNow.current.has(k)) return false
    busyNow.current.add(k)
    setBusy([...busyNow.current])
    setAddError(null)
    try {
      await run()
      return true
    } catch (cause) {
      setAddError({ cause })
      return false
    } finally {
      busyNow.current.delete(k)
      setBusy([...busyNow.current])
    }
  }
  // Throws when it was not kept.
  const keep = async (food: FoodPortion, into: FoodMeal, on: string, own?: boolean) => {
    const { queued, undo } = await keepFood(food, { meal: into, day: on, own })
    haptic.success()
    commit([...addedNow.current, { key: mark(food), name: food.name, meal: into, calories: food.calories, queued, undo }])
    report(addedNow.current)
    // Left before the answer came: the day behind has read without it, and reads again.
    if (!here.current) useFoodNotice.getState().touch()
  }
  const keepHeld = (food: FoodPortion) => held(mark(food), () => keep(food, meal, day))

  const taken = (f: FoodPortion) => added.some((a) => a.key === mark(f))
  // The plus writes it down at once; a second tap takes it back.
  const toggle = (f: FoodPortion) => {
    haptic.select()
    const last = [...addedNow.current].reverse().find((a) => a.key === mark(f))
    if (!last) { void keepHeld(f); return }
    void held(last.key, async () => {
      await last.undo()
      commit(addedNow.current.filter((a) => a !== last))
      report(addedNow.current)
    })
  }
  const addAndLeave = async (food: FoodPortion) => {
    if (await keepHeld(food)) done()
  }
  const open = useCallback((food: FoodPortion, note?: string, scanned?: boolean) => {
    haptic.select()
    setSheet({ food, meal, day, editing: false, note, scanned })
  }, [meal, day])

  // Still real figures, but say which: per 100 g is what reads wrong.
  const openStale = (food: FoodPortion, cause: unknown, scanned?: boolean) =>
    open(food, t('food.log.staleServing', { note: uiMessage({ key: 'food.log.rereadFailed', cause }), serving: food.serving_size }), scanned)
  // The search index answers per 100 g with no serving: a packet is read again in full before it is
  // opened (#171). The plus does not: it takes the amount and figures its row shows.
  const openFound = async (food: FoodPortion, code: string, noNumbers: (name: string) => void) => {
    setReading(code)
    try {
      const product = await client.foodAPI.barcode(code)
      if (product.no_numbers) noNumbers(product.name)
      else open(portion(product))
    } catch (err) {
      openStale(food, err)
    } finally {
      setReading(null)
    }
  }
  const openHad = (food: FoodPortion) => {
    if (servingUnread(food)) void openFound(food, food.barcode!, () => open(food))
    else open(food)
  }
  const openResult = (result: FoodSearchResult, food: FoodPortion) => {
    if (result.no_numbers) write(food.name)
    else if (result.source !== 'off' || !result.barcode) open(food)
    else void openFound(food, result.barcode, write)
  }

  const lookUp = async (code: string) => {
    toList()
    if (byNumber) toWords()
    setUnknown(null)
    // A packet eaten before needs no asking.
    const held = [...usual, ...lists.yesterday, ...lists.mine, ...lists.favorites].find((f) => sameCode(f.barcode, code))
    const unread = !!held && servingUnread(held)
    if (onPhone && held && !unread) { setLookup(null); open(held, undefined, true); return }
    if (!held && scansLeft === 0 && !scannedToday(code)) { setLookup(null); setScansUsed(true); return }
    setLookup({ code, error: null })
    try {
      const product = await client.foodAPI.barcode(code)
      if (!product.no_numbers) { if (!held) noteScan(code); open(portion(product), undefined, true) }
      else if (unread) open(held, undefined, true)
      else write(product.name)
      setLookup(null)
    } catch (err) {
      if (unread) { setLookup(null); openStale(held, err, true); return }
      // Only a 404 means the product is not there; anything else is no answer.
      if (isNotFound(err)) { setLookup(null); setUnknown(code) }
      else setLookup({ code, error: { key: 'food.log.lookupFailedHint', cause: err } })
    }
  }
  const write = (name = '', calories = '') => {
    if (view === 'list' || view === 'all') back.current = view
    setUnknown(null)
    setLookup(null)
    setOwnStart({ name, calories })
    setView('own')
  }
  const startScan = () => {
    haptic.select()
    setUnknown(null)
    if (scansLeft === 0) { setScansUsed(true); return }
    if (byNumber) toWords()
    setView('scan')
  }
  const searchByName = () => { closeAll(); toWords(); field.current?.focus() }
  const scanWithPro = () => openPro('scans')
  const openAll = () => { haptic.select(); back.current = 'all'; setView('all') }
  const closeAll = () => { back.current = 'list'; setView('list') }

  if (view === 'own') {
    return (
      <OwnFoodForm
        name={ownStart.name}
        calories={ownStart.calories}
        onBack={() => toList()}
        onAdd={async (food) => { await keep(food, meal, day, true); done() }}
      />
    )
  }

  const row = (food: FoodPortion, k: string, onOpen = () => openHad(food), onTake = () => toggle(food), noNumbers = false) => (
    <FoodPickRow key={k} food={food} taken={taken(food)} busy={(!!food.barcode && reading === food.barcode) || busy.includes(mark(food))} noNumbers={noNumbers} onOpen={onOpen} onTake={onTake} />
  )
  const credit = (foods: FoodPortion[]) => (foods.some((f) => f.image_url) ? <PhotoCredit many /> : null)
  const action = (icon: typeof Plus, title: string, sub: string | null, onPress: () => void, leads = false) => {
    const IconFor = icon
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        disabled={busy.length > 0}
        className={`min-h-[60px] flex-row items-center gap-3 rounded-xl ${interactive('hover:bg-surface-muted')} active:opacity-60`}
      >
        <View className="h-12 w-12 items-center justify-center rounded-2xl bg-surface-muted"><IconFor size={20} color={accent} /></View>
        <View className="min-w-0 flex-1">
          <AppText variant="subheading">{title}</AppText>
          {sub ? <AppText variant="caption">{sub}</AppText> : null}
        </View>
        {leads ? <ChevronRight size={20} color={colors.txSecondary} /> : null}
      </Pressable>
    )
  }
  const failedSearch = (icon: typeof Plus, title: string, body: string, act?: { title: string; onPress: () => void }) => {
    const IconFor = icon
    return <Notice alert icon={<IconFor size={20} color={accent} />} title={title} text={body} action={act ? { label: act.title, onPress: act.onPress } : undefined} />
  }
  const star = sheet ? entryToResult(sheet.food as FoodLog) : null
  const own = sheet ? kept.own.find((f) => key(f) === key(sheet.food)) : undefined
  const actionError = addError ? apiErrorMessage(addError.cause, t('common.saveFailed')) : favorites.error
  const shown = [...had, ...found.map((f) => f.food)]

  const doneBar = added.length ? (
    <View className="py-2">
      <Button size="pill" title={t('food.add.done', { kcal: whole(kcalOf(added)) })} disabled={busy.length > 0} onPress={done} />
    </View>
  ) : null

  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top']}>
      <Sky page />
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <KeyboardAvoid>
          {view === 'all' ? (
            <>
              <PageHeader back={{ onPress: closeAll, label: t('common.goBack') }} title={t('food.add.all')} />
              <SegmentedControl options={LISTS.map((l) => ({ value: l, label: t(`food.add.list.${l}`) }))} value={chip} onChange={setChip} className="mb-1 mt-3" />
            </>
          ) : (
            <>
              {/* The meal is the page's title to the eye; this is its name. */}
              <AppText variant="title" headingLevel={1} style={SR_ONLY}>{t('food.day.addFood')}</AppText>
              <View className="min-h-12 flex-row items-center gap-1 pt-1">
                <BackButton label={t('common.goBack')} onPress={done} />
                <Menu
                  label={`${t(`food.add.addTo.${meal}`)}, ${t('food.entry.meal')}`}
                  title={t('food.entry.meal')}
                  className="min-h-11 flex-row items-center px-1"
                  items={MEALS.map((m) => ({ label: mealLabel(m), onSelect: () => setMeal(m) }))}
                >
                  <View className="flex-row items-center gap-1">
                    <AppText variant="heading" className="shrink">{t(`food.add.addTo.${meal}`)}</AppText>
                    <ChevronDown size={18} color={colors.txPrimary} />
                  </View>
                </Menu>
              </View>
              <View className="flex-row items-center gap-2 pb-1">
                <View className="min-w-0 flex-1">
                  <SearchField
                    key={byNumber ? 'number' : 'words'}
                    ref={field}
                    {...(byNumber && { keyboardType: 'number-pad' as const, accessibilityLabel: t('food.scan.number') })}
                    autoComplete={Platform.OS === 'web' ? 'off' : undefined}
                    loading={searching}
                    placeholder={t(byNumber ? 'food.scan.number' : 'food.add.placeholder')}
                    value={query}
                    onChangeText={(typed) => { const v = byNumber ? typed.replace(/\D/g, '').slice(0, MAX_BARCODE) : typed; setQuery(v); if (lookup?.error) setLookup(null); if (asked && v.trim() !== asked.q) setAsked(null) }}
                    onSubmitEditing={byNumber ? () => { if (isCode) void lookUp(term) } : onPhone ? ask : undefined}
                  />
                </View>
                {cameraAvailable ? <IconButton icon={ScanBarcode} size="lg" variant="secondary" label={t('food.log.scanLabel')} onPress={startScan} disabled={!!lookup && !lookup.error} /> : null}
              </View>
            </>
          )}
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingTop: 4, paddingBottom: 16, gap: 2 }}
          >
            {view === 'all' ? (
              <>
                {lists[chip].map((f) => row(f, key(f)))}
                {!lists[chip].length ? <AppText variant="body" color="secondary" className="py-6 text-center">{t(`food.add.empty.${chip}`)}</AppText> : null}
                {action(Pencil, t('food.add.writeOne'), t('food.add.writeHint'), () => write(), true)}
                {credit(lists[chip])}
              </>
            ) : lookup && !lookup.error ? <BarcodeLookup code={lookup.code} /> : lookup?.error ? (
              <ErrorState
                title={t('food.log.lookupFailed')}
                message={uiMessage(lookup.error)}
                onRetry={() => { void lookUp(lookup.code) }}
                secondary={<Button title={t('food.log.enterManually')} variant="secondary" onPress={() => write()} />}
              />
            ) : byNumber ? (
              <>
                <AppText variant="body" color="secondary" className="py-3">{t('food.scan.numberHint')}</AppText>
                {isCode ? action(ScanBarcode, t('food.add.lookUp', { code: formatBarcode(term) }), null, () => { void lookUp(term) }) : null}
                {action(Search, t('food.scan.byName'), null, toWords)}
              </>
            ) : !term ? (
              <>
                {usual.map((f) => row(f, key(f)))}
                {!usual.length ? <AppText variant="body" color="secondary" className="py-6 text-center">{t('food.add.empty.often')}</AppText> : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={openAll}
                  className={`min-h-[60px] flex-row items-center gap-3 rounded-xl active:opacity-60 ${interactive('hover:bg-surface-muted')}`}
                >
                  <View className="min-w-0 flex-1">
                    <AppText variant="subheading">{t('food.add.all')}</AppText>
                    <AppText variant="caption">{t('food.add.allHint')}</AppText>
                  </View>
                  <ChevronRight size={20} color={colors.txSecondary} />
                </Pressable>
                {credit(usual)}
              </>
            ) : isCode || isNumber ? (
              <>
                {isCode ? action(ScanBarcode, t('food.add.lookUp', { code: formatBarcode(term) }), null, () => { void lookUp(term) }) : null}
                {isNumber ? action(Plus, t('food.add.quick', { kcal: whole(Number(term.replace(',', '.'))) }), t('food.log.noMacroBreakdown'), () => {
                  const kcal = Number(term.replace(',', '.'))
                  void addAndLeave({ name: `${kcal} kcal`, calories: kcal, protein: 0, carbs: 0, fat: 0, fiber: 0, servings: 1, serving_size: storedServingSize() })
                }) : null}
                {isNumber ? action(Pencil, t('food.add.writeProperly'), t('food.add.writeHint'), () => write('', term.replace(',', '.'))) : null}
              </>
            ) : (
              <>
                {had.map((f) => row(f, `had${key(f)}`))}
                {found.map(({ result, food }, i) => row(
                  food, `${result.barcode}${key(food)}${i}`,
                  () => openResult(result, food),
                  () => { if (result.no_numbers) write(food.name); else toggle(food) },
                  result.no_numbers,
                ))}
                {searching ? <AppText variant="body" color="secondary" className="py-4 text-center">{t('food.log.search.searching')}</AppText> : null}
                {failed === 'busy' ? failedSearch(Clock, t('food.add.busy'), t('food.add.busyHint'), { title: t('food.add.write'), onPress: () => write(term) }) : null}
                {failed === 'offline' ? failedSearch(CloudOff, t('food.add.noSearch'), t('food.add.noSearchHint'), { title: t('food.add.write'), onPress: () => write(term) }) : null}
                {waiting || (onPhone && failed) ? action(Search, t('food.phone.searchAll'), null, ask) : null}
                {!searching && !failed ? (shown.length || waiting ? action(Pencil, t('food.add.notHere'), null, () => write(term), true) : (
                  <>
                    {action(Pencil, t('food.add.writeDown', { name: term }), t('food.add.nothingFound'), () => write(term), true)}
                    {cameraAvailable ? action(ScanBarcode, t('food.add.scanPacket'), null, startScan) : null}
                  </>
                )) : null}
                {onPhone && found.length ? <PhotoCredit data /> : credit(shown)}
              </>
            )}
          </ScrollView>
          {doneBar}
        </KeyboardAvoid>
        <View style={{ height: barInset }} />
      </ContentColumn>

      {view === 'scan' ? <BarcodeScanner onResult={(code) => { void lookUp(code) }} onType={typeNumber} onClose={() => toList()} /> : null}
      <Sheet open={unknown !== null} onClose={() => setUnknown(null)}>
        <SheetHead title={t('food.add.unknownTitle')} sub={formatBarcode(unknown ?? '')} onClose={() => setUnknown(null)} />
        <View className="gap-2 px-[22px]">
          <Button size="pill" title={t('food.add.typeLabel')} onPress={() => write()} />
          {cameraAvailable ? <Button variant="ghost" title={t('food.add.scanAgain')} onPress={startScan} /> : null}
        </View>
      </Sheet>
      <ScansUsedSheet
        open={scansUsed}
        onClose={() => setScansUsed(false)}
        onSearch={searchByName}
        onPro={scanWithPro}
      />
      <AmountSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSubmit={async (food, into, on) => { await keep(food, into, on); done() }}
        star={star ? { on: favorites.favoriteOf(star) !== undefined, busy: favorites.isToggling(star), toggle: () => { void favorites.toggle(star).then(() => useUsualFood.getState().sync(todayStr(), new Date().getHours())) } } : undefined}
        remove={own ? {
          label: t('food.add.forget', { name: own.name }),
          run: async () => {
            await client.foodAPI.deleteOwn(own.id)
            kept.change({ own: kept.own.filter((f) => f.id !== own.id) })
          },
        } : undefined}
      />
      {/* While adding, the tick is the answer: a notice comes only for what the tick cannot say. */}
      {actionError ? <Toast variant="error" icon={AlertCircle} title={actionError} onDismiss={() => { setAddError(null); favorites.setError(null) }} />
        : !added.length ? <FoodToast /> : notice?.queued ? <FoodToast className="bottom-[76px]" /> : null}
    </SafeAreaView>
  )
}
