import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { addDays } from 'date-fns/addDays'
import {
  dateToDay, entryToResult, foodContainer, formatNumber, MAX_SERVINGS, relativeDayLabel, scaledFigures, scaleServing, todayStr,
  useAsyncAction, useFoodAmount, useTranslation, type FoodLog, type FoodMeal, type FoodPortion,
} from '@lyftr/shared'
import { AppText, DateInput, interactive, SegmentedControl, Sheet, SheetHead } from '../ui'
import { ChevronDown, ChevronUp, Star, Trash2 } from '../ui/icons'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { orAway, PadFoot, PadScroll, usePad, useFoot } from '../ui/Pad'
import { RoundButton } from '../ui/RoundButton'
import { SHEET_SOFT } from '../ui/sheetColors'
import { FoodPhoto } from '../nutrition/FoodImage'
import { MEALS, mealLabel } from '../nutrition/nutritionMeta'
import { useTheme } from '../../theme/useTheme'
import { FoodContainer } from '../ui/FoodContainer'
import { SheetPill } from '../ui/SheetPill'
import { PhotoCredit } from './PhotoCredit'
import { grams, served, whole } from './words'

export interface AmountTarget {
  food: FoodPortion
  meal: FoodMeal
  day: string
  /** An entry already written (Save), or a food to add. */
  editing: boolean
  /** Something to say about the figures, above the number. */
  note?: string
  /** Found by its barcode: the sheet says so, as it is the check that it is the right one. */
  scanned?: boolean
}

const GRAMS = numberRule('grams')
const SERVINGS = numberRule('servings')

interface Props {
  target: AmountTarget | null
  onClose: () => void
  onSubmit: (food: FoodPortion, meal: FoodMeal, day: string) => Promise<void>
  /** A bin beside the main button: the entry, or an own food. */
  remove?: { label: string; run: () => Promise<void> }
  star?: { on: boolean; busy: boolean; toggle: () => void }
}

// A product's photo, large. The felt thing holds the place until it comes, and stays if it never does.
function Picture({ food, full, onLoad }: { food: FoodPortion; full: number; onLoad: () => void }) {
  const [loaded, setLoaded] = useState(false)
  const shown = () => { setLoaded(true); onLoad() }
  if (!food.image_url) return <FoodContainer food={served(food)} full={full} />
  return (
    <View className="h-[104px] w-[104px] items-center justify-center self-center">
      {loaded ? null : <FoodContainer food={served(food)} full={full} />}
      {/* The small one the list already has stands until the large one is in. */}
      <View className="absolute">
        <FoodPhoto src={food.image_url} size={104} onLoad={shown} />
      </View>
      <View className="absolute">
        <FoodPhoto src={food.image_url} size={104} large onLoad={shown} />
      </View>
    </View>
  )
}

// One quiet line that says a thing and opens what changes it.
function Fold({ open, label, onPress, children }: { open: boolean; label: string; onPress: () => void; children: ReactNode }) {
  const { colors } = useTheme()
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      aria-expanded={open}
      onPress={onPress}
      className={`min-h-11 flex-row items-center justify-center gap-1 px-[22px] active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <AppText variant="bodySemibold" color="secondary" className="shrink text-center">{children}</AppText>
      <Chevron size={17} color={colors.txSecondary} />
    </Pressable>
  )
}

// How much, for a food being added and for an entry being changed: one sheet for both.
export function AmountSheet({ target, onClose, onSubmit, remove, star }: Props) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const [byServings, setByServings] = useState(false)
  const [figuresOpen, setFiguresOpen] = useState(false)
  const [whenOpen, setWhenOpen] = useState(false)
  const [photo, setPhoto] = useState(false)
  const pad = usePad(['amount'])
  const typing = useFoot(pad).away
  const [meal, setMeal] = useState<FoodMeal>('breakfast')
  const [day, setDay] = useState(todayStr())
  const food = target?.food ?? null
  const item = food ? entryToResult(food as FoodLog) : null
  const counted = item && byServings ? { ...item, serving_quantity: 0 } : item
  const amount = useFoodAmount(counted)
  const { basis, servings, openOnEntry } = amount

  const save = useAsyncAction(async () => {
    if (!item) return
    await onSubmit({ ...scaleServing(item, servings), serving_unit: food?.serving_unit }, meal, day)
    onClose()
  }, t('common.saveFailed'))
  const drop = useAsyncAction(async () => {
    await remove?.run()
    onClose()
  }, t('food.entry.deleteFailed'))

  useEffect(() => {
    if (!target) return
    setByServings(false)
    setFiguresOpen(false)
    setWhenOpen(false)
    setPhoto(false)
    pad.close()
    setMeal(target.meal)
    setDay(target.day)
    save.reset()
    drop.reset()
    openOnEntry(entryToResult(target.food as FoodLog), target.food.servings)
  // Opening on another food is the only thing that starts this over.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  const figures = item ? scaledFigures(item, servings) : null
  const kind = food ? foodContainer(served(food)) : null
  const count = (n: number) => {
    const size = basis ? basis.quantity : 1
    amount.setText(String(+(n * size).toFixed(1)))
  }
  const soft = { backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }
  const preset = (n: number, label: string) => {
    const on = Math.abs(servings - n) < 0.005
    return (
      <Pressable
        key={n}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        aria-pressed={on}
        onPress={() => { pad.close(); count(n) }}
        style={on ? undefined : soft}
        className={`min-h-11 min-w-11 items-center justify-center rounded-full px-3.5 active:opacity-70 ${on ? 'bg-cta' : ''} ${interactive('hover:opacity-80')}`}
      >
        <AppText variant="bodySemibold" color={on ? 'inverse' : 'primary'}>{label}</AppText>
      </Pressable>
    )
  }
  const dayWords = () => {
    const near = day === todayStr() || day === dateToDay(addDays(new Date(), -1))
    return near ? relativeDayLabel(day).toLocaleLowerCase() : relativeDayLabel(day)
  }
  const sub = [
    food?.brand,
    target?.scanned ? t('food.add.fromBarcode') : null,
    // With no weight to count in, say what one serving is.
    !basis && food?.serving_size ? t('food.log.per', { serving: food.serving_size }) : null,
  ].filter(Boolean).join(', ')
  const cells = figures ? [
    [whole(figures.calories), t('food.add.kcalUnit')],
    [`${formatNumber(figures.protein)}\u00a0g`, t('food.macro.protein')],
    [`${formatNumber(figures.carbs)}\u00a0g`, t('food.macro.carbs')],
    [`${formatNumber(figures.fat)}\u00a0g`, t('food.macro.fat')],
    ...(figures.fiber > 0 ? [[`${formatNumber(figures.fiber)}\u00a0g`, t('food.macro.fiber')]] : []),
  ] : []

  const figureLine = figures ? t('food.add.figures', { kcal: whole(figures.calories), protein: grams(figures.protein) }) : '–'
  const whenLine = t('food.add.when', { meal: mealLabel(meal), day: dayWords() })

  return (
    <Sheet open={!!target} onClose={orAway(pad, onClose)}>
      <SheetHead title={food?.name} sub={sub || undefined} onClose={onClose} />
      <PadScroll pad={pad} style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingTop: 6 }}>
        {target?.note ? <AppText variant="caption" className="px-[22px]">{target.note}</AppText> : null}
        {/* Full at a large helping. While the number is typed the room is its own. */}
        {food && !typing ? <Picture key={`${food.name} ${food.image_url}`} food={food} full={servings / 1.5} onLoad={() => setPhoto(true)} /> : null}
        <NumberLine
          rule={{ ...(basis ? GRAMS : SERVINGS), max: MAX_SERVINGS * (basis?.quantity ?? 1) }}
          value={amount.text}
          onChange={(v) => { amount.setText(v) }}
          name={t('food.entry.amount')}
          unit={basis ? basis.unit : t('food.add.servingsUnit', { count: servings })}
          pad={pad}
          id="amount"
        />
        {/* While the number is typed the rest waits under the keys. */}
        {typing ? null : <View className="flex-row flex-wrap justify-center gap-2 px-[22px]">
          {preset(0.5, t('food.add.half'))}
          {preset(1, t(kind && kind !== 'packet' ? `food.add.one.${kind}` : 'food.add.one.serving'))}
          {preset(1.5, t('food.add.large'))}
        </View>}
        {/* An empty or over-full amount says why the button is off. */}
        {servings <= 0 || amount.limitHint ? (
          <AppText variant="caption" color={amount.limitHint ? 'warning' : 'muted'} className="px-[22px] text-center">
            {servings <= 0
              ? (basis ? t('food.log.enterAmountIn', { unit: basis.unit }) : t('food.log.enterAmount'))
              : amount.limitHint}
          </AppText>
        ) : null}
        <Fold open={figuresOpen} label={`${figureLine}. ${t('food.add.allFigures')}`} onPress={() => setFiguresOpen((v) => !v)}>{figureLine}</Fold>
        {figuresOpen ? (
          <View className="items-center gap-2 px-[22px]">
            <View className="flex-row flex-wrap justify-around self-stretch">
              {cells.map(([value, label]) => (
                <View key={label} accessible className="items-center px-1">
                  <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{value}</AppText>
                  <AppText variant="caption">{label}</AppText>
                </View>
              ))}
            </View>
            {basis && servings > 0 ? <AppText variant="caption" className="text-center">{t('food.log.servingsOf', { count: amount.servingsLabel, serving: food?.serving_size })}</AppText> : null}
            {item?.serving_quantity ? (
              <SheetPill
                label={byServings ? t('food.add.inUnit', { unit: item.serving_unit === 'ml' ? 'ml' : 'g' }) : t('food.add.inServings')}
                onPress={() => {
                  const next = !byServings
                  setByServings(next)
                  openOnEntry(next ? { ...item, serving_quantity: 0 } : item, servings)
                }}
              />
            ) : null}
          </View>
        ) : null}
        {typing ? null : <Fold open={whenOpen} label={whenLine} onPress={() => setWhenOpen((v) => !v)}>{whenLine}</Fold>}
        {whenOpen && !typing ? (
          <View className="gap-2 px-[22px]">
            <SegmentedControl size="sm" options={MEALS.map((m) => ({ value: m, label: mealLabel(m) }))} value={meal} onChange={setMeal} />
            <DateInput label={t('food.log.when')} value={day} onChange={setDay} maximumDate={new Date()} />
            {target?.editing && day !== todayStr() ? <View className="items-start"><SheetPill label={t('food.add.toToday')} onPress={() => setDay(todayStr())} /></View> : null}
          </View>
        ) : null}
      </PadScroll>
      {save.error || drop.error ? <AppText variant="caption" color="error" accessibilityRole="alert" className="px-[22px] pt-3">{save.error ?? drop.error}</AppText> : null}
      <PadFoot
        pad={pad}
        title={target?.editing ? t('common.save') : t(`food.add.addTo.${meal}`)}
        onPress={() => { void save.run() }}
        loading={save.busy}
        disabled={servings <= 0 || amount.overLimit}
        before={remove ? <RoundButton testID="food-remove" label={remove.label} icon={Trash2} size={56} disabled={drop.busy} onPress={() => { void drop.run() }} /> : null}
        after={star ? <RoundButton testID="food-star" label={t(star.on ? 'food.favorites.remove' : 'food.favorites.add', { name: food?.name })} icon={Star} size={56} filled={star.on} disabled={star.busy} onPress={star.toggle} /> : null}
      />
      {food?.image_url && !typing ? <PhotoCredit shown={photo} /> : null}
    </Sheet>
  )
}
