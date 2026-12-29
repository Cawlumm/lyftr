import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { displayWeight, formatDay, formatNumber, idempotentLogs, useAsyncAction, useTranslation, weightShort, type LogOutboxEntry } from '@lyftr/shared'
import { ActionSheet, AppText, Alert, ConfirmSheet, UploadStatusIcon, type UploadStatus } from '../ui'
import { CloudUpload, RotateCcw, Trash2 } from '../ui/icons'
import { amountText, whole } from '../food/words'
import { PRESS } from '../ui/interaction'
import { withdraw } from '../../lib/addFood'
import { WeightEntryRow } from '../weight/WeightEntryRow'
import { useServerInfo, useLogOutbox, useSettingsStore } from '../../lib/lyftr'
import { outboxReason, pendingAsFoodLog, pendingAsWeightLog, useCurrentServerUrl } from '../../lib/pendingUploads'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useQueuedWords } from '../../lib/onPhone'

interface Props {
  entry: LogOutboxEntry
  /** Reopens the log form prefilled from the entry; saving it there replaces this one. */
  onEdit: (entry: LogOutboxEntry) => void
}

// A weigh-in or food log saved on this phone that the server does not have yet, drawn by the
// list's own row with a status icon. Not counted in charts, history or stats until it uploads.
// Tapping it opens what can be done with it: upload now or delete while it waits, edit and
// retry once the server has refused it.
export function PendingLogRow({ entry, onEdit }: Props) {
  const { t } = useTranslation()
  const words = useQueuedWords()
  const serverUrl = useCurrentServerUrl()
  const info = useServerInfo()
  const unit = useDisplayUnit()
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const rejected = entry.state === 'rejected'
  const elsewhere = entry.server_url !== serverUrl
  // Weigh-ins are one row per day, so a resend is always safe; food on an old server is not.
  const waitsForUpdate = entry.kind === 'food.log' && !rejected && !elsewhere && entry.attempts > 0 && info != null && !idempotentLogs(info)

  const name = entry.kind === 'food.log'
    ? entry.payload.name
    : t('outbox.weighInName', { weight: formatNumber(displayWeight(entry.payload.weight, unit)), unit: weightShort(unit), date: formatDay(entry.payload.logged_on, 'monthDayYear') })

  // A retry that gets no answer is not a failure of the row: the entry stays, and this says so.
  const upload = useAsyncAction(async () => {
    const r = await useLogOutbox.getState().attempt(entry.client_id)
    if (r.outcome === 'retry' || r.outcome === 'auth' || r.outcome === 'lapsed') throw r.error
  }, words.stillWaiting)

  const remove = useAsyncAction(async () => {
    await withdraw(entry.client_id)
  }, t('outbox.deleteFailed'))

  const explanation = rejected
    ? outboxReason(entry)
    : elsewhere
      ? words.elsewhere(entry.server_url).why
      : waitsForUpdate
        ? t('outbox.oldServer')
        : null

  const actions = [
    ...(!rejected && !elsewhere ? [{ label: words.sendNow, icon: CloudUpload, onPress: () => { void upload.run() } }] : []),
    ...(rejected ? [{ label: t('outbox.editAndRetry'), icon: RotateCcw, onPress: () => onEdit(entry) }] : []),
    { label: t('outbox.deleteFromPhone'), icon: Trash2, destructive: true, onPress: () => { remove.reset(); setConfirming(true) } },
  ]

  const status: UploadStatus = {
    kind: rejected ? 'rejected' : elsewhere ? 'elsewhere' : 'pending',
    label: rejected ? t('outbox.needsFix') : elsewhere ? words.elsewhere(entry.server_url).badge : words.badge,
    onPress: () => setMenuOpen(true),
  }

  const row = entry.kind === 'food.log'
    ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${status.label}`}
        onPress={status.onPress}
        className={`min-h-[52px] flex-row items-center gap-3 py-1.5 ${PRESS.row}`}
      >
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{name}</AppText>
          <AppText variant="caption">{`${amountText(pendingAsFoodLog(entry))}, ${status.label}`}</AppText>
        </View>
        <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{whole(Number(entry.payload.calories) || 0)}</AppText>
        <UploadStatusIcon kind={status.kind} testIdPrefix="food" />
      </Pressable>
    )
    : <WeightEntryRow item={pendingAsWeightLog(entry)} unit={unit} onPress={status.onPress} status={status} />

  return (
    <View>
      {row}
      {upload.error ? <Alert variant="warning" size="compact">{upload.error}</Alert> : null}

      <ActionSheet
        open={menuOpen}
        header={
          <View className="gap-1">
            <AppText variant="subheading" numberOfLines={2}>{name}</AppText>
            {explanation ? <AppText variant="caption" color="secondary">{explanation}</AppText> : null}
          </View>
        }
        actions={actions}
        onClose={() => setMenuOpen(false)}
      />
      <ConfirmSheet
        open={confirming}
        icon={Trash2}
        destructive
        title={entry.kind === 'food.log' ? t('outbox.deleteTitleFood') : t('outbox.deleteTitleWeight')}
        message={words.deleteMessage(name)}
        confirmLabel={t('outbox.deleteConfirm')}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run().then(() => setConfirming(false)) }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </View>
  )
}
