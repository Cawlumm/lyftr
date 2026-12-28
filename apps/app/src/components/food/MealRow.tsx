import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslation, type FoodLog, type FoodMeal, type FoodOutboxEntry } from '@lyftr/shared'
import { AppText, interactive, UploadStatusIcon } from '../ui'
import { Copy, Plus } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { SHEET_SOFT } from '../ui/sheetColors'
import { PendingLogRow } from '../uploads/PendingLogRow'
import { mealLabel } from '../nutrition/nutritionMeta'
import { useTheme } from '../../theme/useTheme'
import { MealThing } from './MealThing'
import { amountText, whole } from './words'
import { useQueuedWords } from '../../lib/onPhone'

/** A meal's usual food, one tap from an empty meal. */
export interface Again {
  names: string[]
  kcal: number
  busy: boolean
  run: () => void
}

interface Props {
  meal: FoodMeal
  entries: FoodLog[]
  /** Written on this phone, not on the server yet. */
  pending: FoodOutboxEntry[]
  kcal: number
  open: boolean
  /** A short or narrow phone. */
  small: boolean
  again?: Again | null
  onToggle: () => void
  onAdd: () => void
  onEntry: (entry: FoodLog) => void
  onPending: (clientId: string) => void
  /** Another day's meal, written on today too. */
  onCopy?: () => void
  /** A copy is being written: nothing takes a second one. */
  copying?: boolean
}

// One meal, once: its thing, its name, what was in it and its calories. It opens where it stands.
export function MealRow({ meal, entries, pending, kcal, open, small, again, onToggle, onAdd, onEntry, onPending, onCopy, copying }: Props) {
  const { t } = useTranslation()
  const words = useQueuedWords()
  const { colors, isDark } = useTheme()
  const name = mealLabel(meal)
  const empty = !entries.length && !pending.length
  const names = [...entries.map((e) => e.name), ...pending.map((e) => e.payload.name)].join(', ')
  const waiting = pending.length ? (pending.some((e) => e.state === 'rejected') ? 'rejected' : 'pending') : null
  const said = [
    name, t('food.macro.kcal', { n: whole(kcal) }), names,
    waiting ? waiting === 'rejected' ? t('outbox.needsFix') : words.badge : null,
  ].filter(Boolean).join(', ')
  const gutter = small ? 'gap-2.5' : 'gap-3.5'
  const column = small ? 'w-[58px]' : 'w-[66px]'
  // What opens under the meal starts where its name does: the same column and gap as the head.
  const under = (children: ReactNode) => (
    <View className={`flex-row pb-2 ${gutter}`}>
      <View className={column} />
      <View className="min-w-0 flex-1">{children}</View>
    </View>
  )
  const link = (label: string, icon: typeof Plus, onPress: () => void, spoken?: string, busy = false) => {
    const Glyph = icon
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ disabled: busy }} disabled={busy} onPress={onPress} className={`min-h-11 flex-row items-center gap-1.5 rounded-xl ${busy ? 'opacity-40' : ''} ${PRESS.control} ${interactive('hover:opacity-70', { disabled: busy })}`}>
        <Glyph size={18} color={colors.teal} />
        <AppText variant="bodySemibold" style={{ color: colors.teal }}>{label}</AppText>
      </Pressable>
    )
  }
  return (
    <View testID={`meal-${meal}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={empty ? t('food.day.mealOpen', { meal: name }) : said}
        accessibilityState={empty ? undefined : { expanded: open }}
        aria-expanded={empty ? undefined : open}
        onPress={empty ? onAdd : onToggle}
        className={`${small ? 'min-h-[62px]' : 'min-h-[76px]'} ${gutter} flex-row items-center rounded-2xl ${PRESS.row} ${interactive('hover:opacity-80')}`}
      >
        <View className={`${column} items-center`}>
          <View style={{ opacity: empty ? 0.38 : 1 }}>
            <MealThing meal={meal} scale={(empty ? 0.8 : 0.62 + 0.2 * Math.min(1, kcal / 700)) * (small ? 0.84 : 1)} />
          </View>
        </View>
        <View className="min-w-0 flex-1">
          <AppText variant="subheading" className="text-[19px] leading-[24px]">{name}</AppText>
          {empty || open ? null : <AppText variant="caption" numberOfLines={1}>{names}</AppText>}
        </View>
        {waiting ? <UploadStatusIcon kind={waiting} testIdPrefix="meal" /> : null}
        {empty ? (
          <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}>
            <Plus size={22} color={colors.teal} />
          </View>
        ) : <AppText variant="subheading" className="text-[20px]" style={{ fontVariant: ['tabular-nums'] }}>{whole(kcal)}</AppText>}
      </Pressable>
      {empty && again ? under(
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t('food.day.addOne', { name: again.names.join(', ') })}, ${t('food.macro.kcal', { n: whole(again.kcal) })}`}
            accessibilityState={{ busy: again.busy }}
            disabled={again.busy}
            onPress={again.run}
            style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
            className={`min-h-[46px] flex-row items-center justify-between gap-2 rounded-full px-3.5 py-1.5 ${PRESS.row} ${interactive('hover:opacity-80')}`}
          >
            <AppText variant="bodySemibold" numberOfLines={2} className="min-w-0 flex-1 text-[14.5px] leading-[19px]">
              {again.names.length > 1 ? t('food.day.againMore', { name: again.names[0], count: again.names.length - 1 }) : t('food.day.again', { name: again.names[0] })}
            </AppText>
            <AppText variant="subheading" style={{ color: colors.teal }}>{whole(again.kcal)}</AppText>
          </Pressable>,
      ) : null}
      {open && !empty ? under(
        <>
          {pending.map((e) => <PendingLogRow key={e.client_id} entry={e} onEdit={(x) => onPending(x.client_id)} />)}
          {entries.map((l) => (
            <Pressable
              key={l.id}
              testID="food-entry"
              accessibilityRole="button"
              accessibilityLabel={`${l.name}, ${amountText(l)}, ${t('food.macro.kcal', { n: whole(l.calories) })}`}
              onPress={() => onEntry(l)}
              className={`min-h-[52px] flex-row items-center gap-3 rounded-xl py-1.5 ${PRESS.row} ${interactive('hover:bg-surface-muted', { inset: true })}`}
            >
              <View className="min-w-0 flex-1">
                <AppText variant="bodySemibold">{l.name}</AppText>
                <AppText variant="caption">{amountText(l)}</AppText>
              </View>
              <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{whole(l.calories)}</AppText>
            </Pressable>
          ))}
          <View className="flex-row flex-wrap gap-x-5">
            {link(t('food.day.addMore'), Plus, onAdd, t(`food.day.addMoreTo.${meal}`))}
            {onCopy && entries.length ? link(t('food.day.copyToToday'), Copy, onCopy, t(`food.day.copyMeal.${meal}`), copying) : null}
          </View>
        </>,
      ) : null}
    </View>
  )
}
