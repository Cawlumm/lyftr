import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { workoutTitle, idempotentWorkouts, relativeDayLabel, rowOfWorkout, useAsyncAction, useTranslation, weightShort, type OutboxEntry } from '@lyftr/shared'
import { ActionSheet, Alert, AppText, ConfirmSheet } from '../ui'
import { CloudUpload, RotateCcw, Trash2 } from '../ui/icons'
import { WallBar } from '../train/WallBar'
import { GUTTER } from '../ui/ContentColumn'
import { useServerInfo, useSettingsStore, useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { outboxReason, pendingAsWorkout, useCurrentServerUrl, usePendingUploads } from '../../lib/pendingUploads'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useQueuedWords } from '../../lib/onPhone'

// A workout finished on this phone that the server does not have yet, drawn by the list's own
// bar (WallBar) with its status in words. Not counted in stats, history or PRs until it uploads.
// Tapping it opens what can be done with it.
export function PendingWorkoutRow({ entry, unit, width }: { entry: OutboxEntry; unit: string; width?: number }) {
  const window = useWindowDimensions()
  const { t } = useTranslation()
  const words = useQueuedWords()
  const serverUrl = useCurrentServerUrl()
  const info = useServerInfo()
  const liveSession = useWorkoutSession((s) => s.session)
  const restoreSession = useWorkoutSession((s) => s.restoreSession)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const workout = pendingAsWorkout(entry)
  const title = workoutTitle(workout)
  const rejected = entry.state === 'rejected'
  const elsewhere = entry.server_url !== serverUrl
  const waitsForUpdate = !rejected && !elsewhere && entry.attempts > 0 && info != null && !idempotentWorkouts(info)
  const canFix = rejected && !liveSession

  // A retry that gets no answer is not a failure of the row: the entry stays, and this says so.
  const upload = useAsyncAction(async () => {
    const r = await useWorkoutOutbox.getState().attempt(entry.client_id)
    if (r.outcome === 'retry' || r.outcome === 'auth' || r.outcome === 'lapsed') throw r.error
  }, words.stillWaiting)

  const remove = useAsyncAction(async () => {
    await useWorkoutOutbox.getState().remove(entry.client_id)
  }, t('workouts.deleteFailed'))

  // Out of the outbox first: a failed remove leaves the entry exactly as it was, and the
  // session is only restored once nothing else holds the workout.
  const fix = useAsyncAction(async () => {
    await useWorkoutOutbox.getState().remove(entry.client_id)
    restoreSession(entry.session)
    router.push('/workouts/active')
  }, t('outbox.openToFixFailed'))

  const explanation = rejected
    ? outboxReason(entry)
    : elsewhere
      ? words.elsewhere(entry.server_url).why
      : waitsForUpdate
        ? t('outbox.oldServer')
        : null

  const actions = [
    ...(!rejected && !elsewhere ? [{ label: words.sendNow, icon: CloudUpload, onPress: () => { void upload.run() } }] : []),
    ...(canFix ? [{ label: t('outbox.openToFix'), icon: RotateCcw, onPress: () => { void fix.run() } }] : []),
    { label: t('outbox.deleteFromPhone'), icon: Trash2, destructive: true, onPress: () => { remove.reset(); setConfirming(true) } },
  ]

  const row = rowOfWorkout(workout)
  const statusLabel = rejected ? t('outbox.needsFix') : elsewhere ? words.elsewhere(entry.server_url).badge : words.badge

  return (
    <View className="gap-2">
      <WallBar
        row={row}
        when={relativeDayLabel(row.day)}
        unit={unit}
        width={width ?? window.width - GUTTER * 2}
        onPress={() => setMenuOpen(true)}
        status={{ label: statusLabel, kind: rejected ? 'rejected' : elsewhere ? 'elsewhere' : 'pending', optionsLabel: t('workouts.card.optionsNamed', { name: title }) }}
      />
      {fix.error ? <Alert variant="error" size="compact">{fix.error}</Alert> : null}
      {upload.error ? <Alert variant="warning" size="compact">{upload.error}</Alert> : null}

      <ActionSheet
        open={menuOpen}
        header={
          <View className="gap-1">
            <AppText variant="subheading" numberOfLines={2}>{title}</AppText>
            {explanation ? <AppText variant="caption" color="secondary">{explanation}</AppText> : null}
            {rejected && !canFix ? <AppText variant="caption" color="secondary">{t('outbox.openToFixBlocked')}</AppText> : null}
          </View>
        }
        actions={actions}
        onClose={() => setMenuOpen(false)}
      />
      <ConfirmSheet
        open={confirming}
        icon={Trash2}
        destructive
        title={t('outbox.deleteTitle')}
        message={words.deleteMessage(title)}
        confirmLabel={t('outbox.deleteConfirm')}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run().then(() => setConfirming(false)) }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </View>
  )
}

// The queued workouts as rows, for the moments the list itself is not on screen (loading, or
// failed to load): they are local, so they never wait for the server.
export function PendingWorkouts({ width }: { width?: number } = {}) {
  const entries = usePendingUploads()
  const unit = weightShort(useDisplayUnit())
  if (!entries.length) return null
  return (
    <View className="gap-3">
      {entries.map((e) => <PendingWorkoutRow key={e.client_id} entry={e} unit={unit} width={width} />)}
    </View>
  )
}
