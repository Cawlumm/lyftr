import { useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { ChevronRight, Edit2, MoreVertical, Scale, Trash2, TrendingDown, TrendingUp } from '../ui/icons'
import { useAsyncAction, displayWeight, entryDay, formatNumber, weightShort, type WeightLog, formatDay, useTranslation } from '@lyftr/shared'
import { ActionSheet, AppText, Card, CardActions, ConfirmSheet, IconButton, LinkCard, UploadStatusIcon, deleteAction, deleteConfirmProps, editAction, type UploadStatus } from '../ui'
import { PRESS } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { trendInk } from '../../theme/theme'
import { client } from '../../lib/lyftr'

interface Props {
  item: WeightLog
  /** The next (older) entry, for the day-over-day delta chip. */
  next?: WeightLog
  unit: 'lbs' | 'kg' | ''
  /** Called after a successful server delete — the screen reloads list + stats + chart. */
  onDeleted: (id: number) => void
  /** A weigh-in that is only on this phone: the same row with a status icon after its figure. A tap
   *  or its menu opens its own actions (PendingLogRow), so the server's detail/edit/delete are not offered. */
  status?: UploadStatus
}

// A weight history row, mirroring WorkoutCard / ProgramCard: the row taps through to the
// detail (which also has Edit/Delete top-right), AND a kebab (⋮) opens a native ActionSheet
// (Edit / Delete). Edit deep-links the detail straight into its inline edit form (?edit=1);
// Delete routes through the shared ConfirmSheet.
export function WeightEntryRow({ item, next, unit, onDeleted, status }: Props) {
  const { t } = useTranslation()
  const { colors, accent, mode } = useTheme()
  const wUnit = weightShort(unit)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const deltaLbs = next ? item.weight - next.weight : 0
  const displayW = displayWeight(item.weight, unit)
  const displayDelta = displayWeight(Math.abs(deltaLbs), unit)
  const dateLabel = formatDay(entryDay(item), 'monthDayYear')

  // The catch here just put the card back - "a failed delete quietly restores the
  // card" - which is indistinguishable from a tap that never registered. The
  // confirm stays up now and says why it did not work.
  const remove = useAsyncAction(async () => {
    await client.weightAPI.delete(item.id)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    onDeleted(item.id)
  }, t('weight.deleteFailed'))

  const body = (
    <>
      <View className="h-11 w-11 items-center justify-center rounded-xl border border-brand-500/20 bg-brand-500/10">
        <Scale size={20} color={accent} />
      </View>
      <View className="min-w-0 flex-1">
        {status ? (
          <View className="flex-row items-center gap-1.5">
            <Text className="shrink font-sans-semibold text-sm text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>
              {formatNumber(displayW)} {wUnit}
            </Text>
            <UploadStatusIcon kind={status.kind} testIdPrefix="weight" />
          </View>
        ) : (
          <Text className="font-sans-semibold text-sm text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>
            {formatNumber(displayW)} {wUnit}
          </Text>
        )}
        <AppText variant="caption" color="muted" className="mt-0.5">{dateLabel}</AppText>
        {deltaLbs !== 0 || item.notes ? (
          <View className="mt-0.5 flex-row items-center gap-x-2 overflow-hidden">
            {deltaLbs !== 0 ? (
              <View className="flex-row items-center gap-0.5">
                {deltaLbs < 0 ? <TrendingDown size={12} color={trendInk(deltaLbs, mode)} /> : <TrendingUp size={12} color={trendInk(deltaLbs, mode)} />}
                <Text className="font-sans-medium text-xs" style={{ color: trendInk(deltaLbs, mode), fontVariant: ['tabular-nums'] }}>
                  {formatNumber(displayDelta)}
                </Text>
              </View>
            ) : null}
            {deltaLbs !== 0 && item.notes ? <AppText variant="caption" color="muted">·</AppText> : null}
            {item.notes ? <AppText variant="caption" color="muted" numberOfLines={1} className="flex-1">{item.notes}</AppText> : null}
          </View>
        ) : null}
      </View>
    </>
  )

  const confirmSheet = (
    <ConfirmSheet
      {...deleteConfirmProps({ title: t('weight.deleteTitle'), subject: t('weight.deleteSubject', { date: dateLabel, weight: formatNumber(displayW), unit: wUnit }) })}
      open={confirming}
      busy={remove.busy}
      error={remove.error}
      onConfirm={() => { void remove.run() }}
      onCancel={() => { setConfirming(false); remove.reset() }}
    />
  )

  if (status) {
    // The row's tap is laid over the card and its menu sits above as a sibling, as the workout
    // card does: a button inside a button is invalid on the web.
    const label = t('weight.row.options', { weight: formatNumber(displayW), unit: wUnit })
    return (
      <Card className="mb-2 flex-row items-center gap-3 rounded-2xl">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${formatNumber(displayW)} ${wUnit}, ${dateLabel}, ${status.label}`}
          onPress={status.onPress}
          style={StyleSheet.absoluteFill}
          className={`rounded-2xl ${PRESS.row}`}
        />
        <View style={{ pointerEvents: 'none' }} className="min-w-0 flex-1 flex-row items-center gap-3">
          {body}
        </View>
        <IconButton icon={MoreVertical} label={label} variant="ghost" size="sm" onPress={status.onPress} />
        <View style={{ pointerEvents: 'none' }}>
          <ChevronRight size={16} color={colors.txMuted} />
        </View>
      </Card>
    )
  }

  // Web: a real link to the entry, with Edit and Delete beside it (a menu below sm), as the
  // workout cards do.
  if (Platform.OS === 'web') {
    return (
      <View className="mb-2">
        <LinkCard
          href={`/weight/${item.id}`}
          onPress={() => router.push(`/weight/${item.id}`)}
          label={t('weight.row.link', { weight: formatNumber(displayW), unit: wUnit, date: dateLabel })}
          actions={
            <CardActions
              label={t('weight.row.options', { weight: formatNumber(displayW), unit: wUnit })}
              disabled={remove.busy}
              items={[
                { label: t('common.edit'), namedLabel: t('weight.row.editNamed', { weight: formatNumber(displayW), unit: wUnit, date: dateLabel }), icon: Edit2, onSelect: () => router.push(`/weight/${item.id}?edit=1`) },
                { label: t('common.delete'), namedLabel: t('weight.row.deleteNamed', { weight: formatNumber(displayW), unit: wUnit, date: dateLabel }), icon: Trash2, destructive: true, onSelect: () => setConfirming(true) },
              ]}
            />
          }
        >
          {body}
        </LinkCard>
        {confirmSheet}
      </View>
    )
  }

  return (
    <Pressable onPress={() => router.push(`/weight/${item.id}`)} className={`mb-2 ${PRESS.card}`}>
      <Card className="flex-row items-center gap-3 rounded-2xl">
        {body}
        <IconButton
          icon={MoreVertical}
          label={t('weight.row.options', { weight: formatNumber(displayW), unit: wUnit })}
          variant="ghost"
          size="sm"
          onPress={() => setMenuOpen(true)}
          disabled={remove.busy}
        />
        <ChevronRight size={16} color={colors.txMuted} />
      </Card>

      <ActionSheet
        open={menuOpen}
        layout="row"
        onClose={() => setMenuOpen(false)}
        header={
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-xl border border-brand-500/20 bg-brand-500/10">
              <Scale size={20} color={accent} />
            </View>
            <View className="flex-1">
              <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{formatNumber(displayW)} {wUnit}</AppText>
              <AppText variant="caption" color="muted" numberOfLines={1} className="mt-0.5">
                {dateLabel}{item.notes ? ` · ${item.notes}` : ''}
              </AppText>
            </View>
          </View>
        }
        actions={[
          editAction(() => router.push(`/weight/${item.id}?edit=1`)),
          deleteAction(() => setConfirming(true)),
        ]}
      />

      {confirmSheet}
    </Pressable>
  )
}
