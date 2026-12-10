import { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { apiErrorMessage, formatDay, idempotentWorkouts, useAsyncAction, useTranslation, type OutboxEntry } from '@lyftr/shared'
import { ActionSheet, Alert, AppText, Button, Card, ConfirmSheet, IconButton, Tag } from '../ui'
import { CloudUpload, MoreVertical, RotateCcw, Smartphone, Trash2 } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { useServerInfo, useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { outboxReason, pendingSummary, serverHost, useCurrentServerUrl, usePendingUploads } from '../../lib/pendingUploads'

// A workout finished on this phone that the server does not have yet. Not counted in stats,
// history or PRs until it uploads; its own card says so.
export function PendingWorkoutCard({ entry }: { entry: OutboxEntry }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const serverUrl = useCurrentServerUrl()
  const info = useServerInfo()
  const liveSession = useWorkoutSession((s) => s.session)
  const restoreSession = useWorkoutSession((s) => s.restoreSession)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const { name, day, sets } = pendingSummary(entry)
  const rejected = entry.state === 'rejected'
  const elsewhere = entry.server_url !== serverUrl
  const waitsForUpdate = !rejected && !elsewhere && entry.attempts > 0 && info != null && !idempotentWorkouts(info)
  const canFix = rejected && !liveSession

  // A retry that gets no answer is not a failure of the card: the entry stays, and this says so.
  const upload = useAsyncAction(async () => {
    const r = await useWorkoutOutbox.getState().attempt(entry.client_id)
    if (r.outcome === 'retry' || r.outcome === 'auth') throw r.error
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
  const openToFix = () => { void fix.run() }

  const actions = [
    ...(!rejected && !elsewhere ? [{ label: t('outbox.uploadNow'), icon: CloudUpload, onPress: () => { void upload.run() } }] : []),
    ...(canFix ? [{ label: t('outbox.openToFix'), icon: RotateCcw, onPress: openToFix }] : []),
    { label: t('outbox.deleteFromPhone'), icon: Trash2, destructive: true, onPress: () => { remove.reset(); setConfirming(true) } },
  ]

  return (
    <Card className="gap-3 rounded-2xl">
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-xl border border-surface-border bg-surface-muted" style={{ opacity: elsewhere ? 0.5 : 1 }}>
          <Smartphone size={20} color={colors.txMuted} />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <AppText variant="subheading" numberOfLines={rejected ? 2 : 1} style={{ opacity: elsewhere ? 0.6 : 1 }}>{name}</AppText>
          <AppText variant="caption" color="muted" numberOfLines={1}>
            {formatDay(day, 'monthDayYear')} · {t('outbox.sets', { count: sets })}
          </AppText>
          <Tag label={rejected ? t('outbox.needsFix') : t('outbox.notUploaded')} />
        </View>
        <IconButton
          icon={MoreVertical}
          label={t('outbox.optionsNamed', { name })}
          variant="ghost"
          size="md"
          onPress={() => setMenuOpen(true)}
        />
      </View>

      {elsewhere ? <AppText variant="caption" color="secondary">{t('outbox.willUploadTo', { host: serverHost(entry.server_url) })}</AppText> : null}
      {waitsForUpdate ? <AppText variant="caption" color="muted">{t('outbox.oldServer')}</AppText> : null}
      {rejected ? <Alert variant="error" size="compact">{outboxReason(entry)}</Alert> : null}
      {fix.error ? <Alert variant="error" size="compact">{fix.error}</Alert> : null}
      {upload.error ? <Alert variant="warning" size="compact">{upload.error}</Alert> : null}

      {rejected && canFix ? <Button title={t('outbox.openToFix')} variant="secondary" onPress={openToFix} /> : null}
      {rejected && !canFix ? <AppText variant="caption" color="muted">{t('outbox.openToFixBlocked')}</AppText> : null}
      {!rejected && !elsewhere ? (
        <Button
          title={t('outbox.uploadNow')}
          variant="secondary"
          loading={upload.busy}
          loadingTitle={t('outbox.uploading')}
          onPress={() => { void upload.run() }}
        />
      ) : null}

      <ActionSheet open={menuOpen} title={t('outbox.notUploaded')} subtitle={name} actions={actions} onClose={() => setMenuOpen(false)} />
      <ConfirmSheet
        open={confirming}
        icon={Trash2}
        destructive
        title={t('outbox.deleteTitle')}
        message={t('outbox.deleteMessage', { name })}
        confirmLabel={t('outbox.deleteConfirm')}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run().then(() => setConfirming(false)) }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </Card>
  )
}

// The queued workouts, as a stack of cards. Renders nothing when there are none, so a screen
// can place it above its list and above its page-level error alike.
export function PendingWorkouts() {
  const entries = usePendingUploads()
  if (!entries.length) return null
  return (
    <View className="gap-3">
      {entries.map((e) => <PendingWorkoutCard key={e.client_id} entry={e} />)}
    </View>
  )
}
