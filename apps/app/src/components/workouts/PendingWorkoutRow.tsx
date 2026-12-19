import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { defaultDistanceUnit, idempotentWorkouts, useAsyncAction, useTranslation, weightShort, type OutboxEntry } from '@lyftr/shared'
import { ActionSheet, Alert, AppText, ConfirmSheet } from '../ui'
import { CloudUpload, RotateCcw, Trash2 } from '../ui/icons'
import { WorkoutCard } from './WorkoutCard'
import { useServerInfo, useSettingsStore, useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { outboxReason, pendingAsWorkout, serverHost, useCurrentServerUrl, usePendingUploads } from '../../lib/pendingUploads'

// A workout finished on this phone that the server does not have yet, drawn by the list's own
// row (WorkoutCard) with a status icon. Not counted in stats, history or PRs until it uploads.
// Tapping it opens what can be done with it.
export function PendingWorkoutRow({ entry, unit, distanceUnit }: { entry: OutboxEntry; unit: string; distanceUnit?: string }) {
  const { t } = useTranslation()
  const serverUrl = useCurrentServerUrl()
  const info = useServerInfo()
  const liveSession = useWorkoutSession((s) => s.session)
  const restoreSession = useWorkoutSession((s) => s.restoreSession)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const workout = pendingAsWorkout(entry)
  const rejected = entry.state === 'rejected'
  const elsewhere = entry.server_url !== serverUrl
  const waitsForUpdate = !rejected && !elsewhere && entry.attempts > 0 && info != null && !idempotentWorkouts(info)
  const canFix = rejected && !liveSession

  // A retry that gets no answer is not a failure of the row: the entry stays, and this says so.
  const upload = useAsyncAction(async () => {
    const r = await useWorkoutOutbox.getState().attempt(entry.client_id)
    if (r.outcome === 'retry' || r.outcome === 'auth' || r.outcome === 'lapsed') throw r.error
  }, t('outbox.stillOffline'))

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
      ? t('outbox.willUploadTo', { host: serverHost(entry.server_url) })
      : waitsForUpdate
        ? t('outbox.oldServer')
        : null

  const actions = [
    ...(!rejected && !elsewhere ? [{ label: t('outbox.uploadNow'), icon: CloudUpload, onPress: () => { void upload.run() } }] : []),
    ...(canFix ? [{ label: t('outbox.openToFix'), icon: RotateCcw, onPress: () => { void fix.run() } }] : []),
    { label: t('outbox.deleteFromPhone'), icon: Trash2, destructive: true, onPress: () => { remove.reset(); setConfirming(true) } },
  ]

  const status: ComponentProps<typeof WorkoutCard>['status'] = {
    kind: rejected ? 'rejected' : elsewhere ? 'elsewhere' : 'pending',
    label: rejected ? t('outbox.needsFix') : elsewhere ? t('outbox.otherServer') : t('outbox.notUploaded'),
    onPress: () => setMenuOpen(true),
  }

  return (
    <View className="gap-2">
      <WorkoutCard
        workout={workout}
        unit={unit}
        distanceUnit={distanceUnit}
        onPress={() => setMenuOpen(true)}
        onDeleted={() => {}}
        status={status}
      />
      {fix.error ? <Alert variant="error" size="compact">{fix.error}</Alert> : null}
      {upload.error ? <Alert variant="warning" size="compact">{upload.error}</Alert> : null}

      <ActionSheet
        open={menuOpen}
        header={
          <View className="gap-1">
            <AppText variant="subheading" numberOfLines={2}>{workout.name}</AppText>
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
        message={t('outbox.deleteMessage', { name: workout.name })}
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
export function PendingWorkouts() {
  const entries = usePendingUploads()
  const settings = useSettingsStore((s) => s.settings)
  const unit = weightShort(settings.weight_unit)
  const distanceUnit = settings.distance_unit ?? defaultDistanceUnit(settings.weight_unit)
  if (!entries.length) return null
  return (
    <View className="gap-3">
      {entries.map((e) => <PendingWorkoutRow key={e.client_id} entry={e} unit={unit} distanceUnit={distanceUnit} />)}
    </View>
  )
}
