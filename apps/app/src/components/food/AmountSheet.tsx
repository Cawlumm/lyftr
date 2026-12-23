import { useEffect, useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import {
  entryToResult, foodContainer, formatNumber, MAX_SERVINGS, scaledFigures, scaleServing, todayStr, useAsyncAction, useFoodAmount,
  useTranslation, type FoodLog, type FoodMeal, type FoodPortion,
} from '@lyftr/shared'
import { AppText, DateInput, IconButton, interactive, SegmentedControl, Sheet, SheetHead } from '../ui'
import { Star, Trash2 } from '../ui/icons'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { orAway, PadFoot, PadScroll, usePad, useFoot } from '../ui/Pad'
import { SHEET_SOFT } from '../ui/sheetColors'
import { FoodThumb } from '../nutrition/FoodImage'
import { MEALS, mealLabel } from '../nutrition/nutritionMeta'
import { useTheme } from '../../theme/useTheme'
import { FoodContainer } from '../ui/FoodContainer'
import { SheetPill } from '../ui/SheetPill'
import { served, whole } from './words'

export interface AmountTarget {
  food: FoodPortion
  meal: FoodMeal
  day: string
  /** An entry already written (Save), or a food to add. */
  editing: boolean
  /** Something to say about the figures, above the number. */
  note?: string
}

const GRAMS = numberRule('grams')

interface Props {
  target: AmountTarget | null
  onClose: () => void
  onSubmit: (food: FoodPortion, meal: FoodMeal, day: string) => Promise<void>
  /** A bin in the sheet's head: the entry, or an own food. */
  remove?: { label: string; run: () => Promise<void> }
  star?: { on: boolean; busy: boolean; toggle: () => void }
}

// How much, for a food being added and for an entry being changed: one sheet for both.
export function AmountSheet({ target, onClose, onSubmit, remove, star }: Props) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { height } = useWindowDimensions()
  const [byServings, setByServings] = useState(false)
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
  const cells = figures ? [
    [whole(figures.calories), t('food.add.kcalUnit')],
    [`${formatNumber(figures.protein)} g`, t('food.macro.protein')],
    [`${formatNumber(figures.carbs)} g`, t('food.macro.carbs')],
    [`${formatNumber(figures.fat)} g`, t('food.macro.fat')],
    ...(figures.fiber > 0 ? [[`${formatNumber(figures.fiber)} g`, t('food.macro.fiber')]] : []),
  ] : []

  return (
    <Sheet open={!!target} onClose={orAway(pad, onClose)}>
      <SheetHead onClose={onClose} right={star || remove ? (
        <View className="flex-row items-center">
          {remove ? <IconButton icon={Trash2} variant="ghost" size="md" label={remove.label} onPress={() => { void drop.run() }} disabled={drop.busy} /> : null}
          {star ? <IconButton icon={Star} size="md" variant={star.on ? 'brand' : 'ghost'} label={t(star.on ? 'food.favorites.remove' : 'food.favorites.add', { name: food?.name })} onPress={star.toggle} disabled={star.busy} /> : null}
        </View>
      ) : null}>
        <View className="flex-row items-center gap-3">
          {food?.image_url ? <FoodThumb src={food.image_url} size={40} /> : null}
          <View className="min-w-0 flex-1">
            <AppText variant="heading" numberOfLines={2}>{food?.name}</AppText>
            {food?.brand || food?.serving_size ? (
              <AppText variant="caption" numberOfLines={2}>{[food.brand, food.serving_size ? t('food.log.per', { serving: food.serving_size }) : ''].filter(Boolean).join(', ')}</AppText>
            ) : null}
          </View>
        </View>
      </SheetHead>
      <PadScroll pad={pad} style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingTop: 6 }}>
        {target?.note ? <AppText variant="caption" className="px-[22px]">{target.note}</AppText> : null}
        {/* Full at a large helping. */}
        {/* A short phone needs the room for the number while it is typed. */}
        {food && !(typing && height < 700) ? <FoodContainer food={served(food)} full={servings / 1.5} /> : null}
        <NumberLine
          rule={{ ...GRAMS, step: basis ? 10 : 0.5, max: MAX_SERVINGS * (basis?.quantity ?? 1) }}
          value={amount.text}
          onChange={(v) => { amount.setText(v) }}
          name={t('food.entry.amount')}
          unit={basis ? basis.unit : t('food.add.servingsUnit', { count: servings })}
          pad={pad}
          id="amount"
        />
        <View className="flex-row flex-wrap justify-around px-[22px]">
          {cells.map(([value, label]) => (
            <View key={label} accessible className="items-center px-1">
              <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{value}</AppText>
              <AppText variant="caption">{label}</AppText>
            </View>
          ))}
        </View>
        {/* While the number is typed the rest waits under the keys. */}
        {typing ? null : <View className="flex-row flex-wrap justify-center gap-2 px-[22px]">
          {preset(0.5, t('food.add.half'))}
          {preset(1, t(kind && kind !== 'packet' ? `food.add.one.${kind}` : 'food.add.one.serving'))}
          {preset(1.5, t('food.add.large'))}
          {item?.serving_quantity ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const next = !byServings
                setByServings(next)
                openOnEntry(next ? { ...item, serving_quantity: 0 } : item, servings)
              }}
              style={soft}
              className="min-h-11 min-w-11 items-center justify-center rounded-full px-3.5 active:opacity-70"
            >
              <AppText variant="bodySemibold">{byServings ? t('food.add.inUnit', { unit: item.serving_unit === 'ml' ? 'ml' : 'g' }) : t('food.add.inServings')}</AppText>
            </Pressable>
          ) : null}
        </View>}
        {/* An empty or over-full amount says why the button is off. */}
        {servings <= 0 || amount.limitHint || basis ? (
          <AppText variant="caption" color={amount.limitHint ? 'warning' : 'muted'} className="px-[22px] text-center">
            {servings <= 0
              ? (basis ? t('food.log.enterAmountIn', { unit: basis.unit }) : t('food.log.enterAmount'))
              : amount.limitHint ?? t('food.log.servingsOf', { count: amount.servingsLabel, serving: food?.serving_size })}
          </AppText>
        ) : null}
        {typing ? null : <View className="gap-2 px-[22px]">
          <SegmentedControl size="sm" options={MEALS.map((m) => ({ value: m, label: mealLabel(m) }))} value={meal} onChange={setMeal} />
          <DateInput label={t('food.log.when')} value={day} onChange={setDay} maximumDate={new Date()} />
        </View>}
      </PadScroll>
      {save.error || drop.error ? <AppText variant="caption" color="error" accessibilityRole="alert" className="px-[22px] pt-3">{save.error ?? drop.error}</AppText> : null}
      <PadFoot
        pad={pad}
        title={target?.editing ? t('common.save') : t('food.add.addTo', { meal: mealLabel(meal) })}
        onPress={() => { void save.run() }}
        loading={save.busy}
        disabled={servings <= 0 || amount.overLimit}
      />
      {target?.editing && day !== todayStr() && !typing ? <View className="items-start px-[22px] pt-2"><SheetPill label={t('food.add.toToday')} onPress={() => setDay(todayStr())} /></View> : null}
    </Sheet>
  )
}
