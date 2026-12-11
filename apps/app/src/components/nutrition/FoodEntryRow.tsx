import { formatLoggedAmount, useAsyncAction, useTranslation } from '@lyftr/shared'
import { useState, type ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { ChevronRight, MoreVertical } from '../ui/icons'
import type { FoodLog } from '@lyftr/shared'
import { ActionSheet, AppText, ConfirmSheet, IconButton, UploadStatusIcon, deleteAction, deleteConfirmProps, editAction, interactive, type UploadStatus } from '../ui'
import { linkProps } from '../ui/link'
import { PRESS } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { client } from '../../lib/lyftr'
import { FoodThumb } from './FoodImage'
import { MacroSummary } from './MacroSummary'
import { MEAL_COLORS, MEAL_ICONS, MEAL_INK, mealLabel, type Meal } from './nutritionMeta'

// Compact meal tag shown on each row now that meals share one list (icon + label in the
// meal's tint), and large on the entry's own screen. 8-digit hex (#RRGGBBAA) for the
// fill/border is fine on RN core Views. The label is MEAL_INK, not the tint: the tint is
// 1.4 to 2.6:1 on its own 10% fill in light.
export function MealChip({ meal, large = false }: { meal: Meal; large?: boolean }) {
  useTranslation()
  const { mode } = useTheme()
  const Icon = MEAL_ICONS[meal]
  const color = MEAL_COLORS[meal]
  return (
    <View className={`flex-row items-center self-start rounded-full border ${large ? 'gap-1.5 px-2.5 py-1' : 'gap-1 px-2 py-0.5'}`} style={{ backgroundColor: `${color}1A`, borderColor: `${color}40` }}>
      <Icon size={large ? 13 : 11} color={color} />
      <AppText variant="caption" style={{ ...(large ? null : { fontSize: 10 }), color: MEAL_INK[mode][meal], fontWeight: '700' }}>{mealLabel(meal)}</AppText>
    </View>
  )
}

interface Props {
  entry: FoodLog
  /** First row in a meal has no top divider. */
  first: boolean
  /** Tap the row → the entry's view screen. */
  onPress: () => void
  /** Kebab → Edit → the shared log/edit flow. */
  onEdit: () => void
  /** Called after a successful server delete — the screen drops the row + refetches stats. */
  onDeleted: (id: number) => void
  /** An entry that is only on this phone: the same row with a status icon after its name. A tap
   *  or its menu opens its own actions (PendingLogRow), so the server's view/edit/delete are not offered. */
  status?: UploadStatus
}

// A logged food entry row, mirroring WorkoutCard / ProgramCard: the row taps through to a
// view screen (which also has Edit/Delete top-right), AND a kebab (⋮) opens a native
// ActionSheet (Edit / Delete) with a thumbnail+macros preview header. Delete routes through
// the shared ConfirmSheet.
export function FoodEntryRow({ entry, first, onPress, onEdit, onDeleted, status }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  // The catch here just put the card back - "a failed delete quietly restores the
  // card" - which is indistinguishable from a tap that never registered. The
  // confirm stays up now and says why it did not work.
  const remove = useAsyncAction(async () => {
    await client.foodAPI.delete(entry.id)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    onDeleted(entry.id)
  }, t('food.entry.deleteFailed'))

  const Thumb = ({ size = 44 }: { size?: number }) => <FoodThumb src={entry.image_url} size={size} />

  const amount = entry.servings !== 1 ? <AppText variant="caption" color="muted">{formatLoggedAmount(entry)}</AppText> : null
  const summary = (lead?: ReactNode) => (
    <MacroSummary calories={entry.calories} protein={entry.protein} carbs={entry.carbs} fat={entry.fat} lead={lead} trail={amount} />
  )

  // The name has the full line to itself; the meal tag, calories and macros share the one under it.
  const info = (
    <>
      <Thumb />
      <View className="min-w-0 flex-1">
        {status ? (
          <View className="flex-row items-center gap-1.5">
            <AppText variant="bodySemibold" numberOfLines={1} className="shrink">{entry.name}</AppText>
            <UploadStatusIcon kind={status.kind} testIdPrefix="food" />
          </View>
        ) : (
          <AppText variant="bodySemibold" numberOfLines={1}>{entry.name}</AppText>
        )}
        {summary(<MealChip meal={entry.meal} />)}
      </View>
    </>
  )

  const options = (
    <IconButton
      icon={MoreVertical}
      label={t('food.entry.optionsNamed', { name: entry.name })}
      variant="ghost"
      size="sm"
      onPress={() => setMenuOpen(true)}
      disabled={remove.busy}
    />
  )

  const sheets = (
    <>
      <ActionSheet
        open={menuOpen}
        layout="row"
        onClose={() => setMenuOpen(false)}
        header={
          <View className="flex-row items-center gap-3">
            <Thumb size={52} />
            <View className="flex-1">
              <AppText variant="subheading" numberOfLines={1}>{entry.name}</AppText>
              {summary()}
            </View>
          </View>
        }
        actions={[
          editAction(() => onEdit()),
          deleteAction(() => setConfirming(true)),
        ]}
      />

      <ConfirmSheet
        {...deleteConfirmProps({ title: t('food.entry.deleteTitle'), name: entry.name })}
        open={confirming}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run() }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </>
  )

  if (status) {
    // The row's tap is laid over it and the menu sits above as a sibling, as the workout card
    // does: a button inside a button is invalid on the web.
    return (
      <View className={`flex-row items-center gap-3 px-4 py-3 ${first ? '' : 'border-t border-surface-border'}`}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${entry.name}, ${status.label}`}
          onPress={status.onPress}
          style={StyleSheet.absoluteFill}
          className={interactive(PRESS.row, { inset: true })}
        />
        <View style={{ pointerEvents: 'none' }} className="min-w-0 flex-1 flex-row items-center gap-3">
          {info}
        </View>
        <IconButton
          icon={MoreVertical}
          label={t('food.entry.optionsNamed', { name: entry.name })}
          variant="ghost"
          size="sm"
          onPress={status.onPress}
        />
        <View style={{ pointerEvents: 'none' }}>
          <ChevronRight size={16} color={colors.txMuted} />
        </View>
      </View>
    )
  }

  // Web: the row is a real link to the entry (middle-click, open in new tab), laid over the
  // row with the options button above it as a sibling, as LinkCard does: a button inside a
  // link is invalid.
  if (Platform.OS === 'web') {
    return (
      <View className={`flex-row items-center gap-3 px-4 py-3 hover:bg-surface-muted/50 ${first ? '' : 'border-t border-surface-border'}`}>
        <Pressable
          {...linkProps(`/nutrition/${entry.id}`, onPress)}
          accessibilityLabel={entry.name}
          style={StyleSheet.absoluteFill}
          className={interactive('', { inset: true })}
        />
        <View style={{ pointerEvents: 'none' }} className="min-w-0 flex-1 flex-row items-center gap-3">
          {info}
        </View>
        {options}
        <View style={{ pointerEvents: 'none' }}>
          <ChevronRight size={16} color={colors.txMuted} />
        </View>
        {sheets}
      </View>
    )
  }

  return (
    <Pressable
      onPress={onPress}
      className={`flex-row items-center gap-3 px-4 py-3 ${PRESS.row} ${first ? '' : 'border-t border-surface-border'}`}
    >
      {info}
      {options}
      <ChevronRight size={16} color={colors.txMuted} />

      {sheets}
    </Pressable>
  )
}
