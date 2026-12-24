import { useRef, useState } from 'react'
import { View } from 'react-native'
import { formatDay, instantToDay, useTranslation, type BackupPreview, type Translate } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { AppText } from '../ui/Typography'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { Toggle } from '../ui/Toggle'

const REFUSED = {
  foreign: 'backup.foreign',
  newer: 'backup.newer',
  damaged: 'backup.damaged',
  unread: 'backup.unread',
} as const

export type LoadFailure = (typeof REFUSED)[keyof typeof REFUSED] | 'backup.loadFailed' | 'backup.loadFailedAside'

const failureOf = (error: unknown): LoadFailure =>
  (error as { putAside?: boolean } | null)?.putAside ? 'backup.loadFailedAside' : REFUSED[(error as { backupReason?: keyof typeof REFUSED } | null)?.backupReason as keyof typeof REFUSED] ?? 'backup.loadFailed'

/** "48 workouts, 2 programs, from 2 March." */
function contentsOf(t: Translate, { counts, exportedAt }: BackupPreview): string {
  const parts = (['workout', 'program', 'food', 'weight', 'exercise'] as const)
    .filter((kind) => counts[kind])
    .map((kind) => t(`backup.count.${kind}`, { count: counts[kind] }))
  const what = parts.join(', ') || t('backup.count.nothing')
  return exportedAt ? t('backup.from', { what, date: formatDay(instantToDay(exportedAt), 'monthDayYear') }) : `${what}.`
}

// Picking a file, showing what it holds and loading it. `start` opens the picker; `sheet` is the
// question, which has to stay mounted. The load waits until the question has gone: loading can change
// the screen under it, and a sheet still closing then is lost on an iPhone.
export function useLoadBackup({ broken = false } = {}) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [open, setOpen] = useState(false)
  const [bringBack, setBringBack] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<LoadFailure | null>(null)
  const [loaded, setLoaded] = useState(false)
  const confirmed = useRef(false)
  const inFlight = useRef(false)

  // One at a time: a second tap on the row must not open a second picker.
  const once = async (run: () => Promise<void>) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      await run()
    } catch (error) {
      setFailure(failureOf(error))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const start = () => once(async () => {
    setFailure(null)
    setLoaded(false)
    const picked = await backupFiles!.pick()
    if (!picked) return
    setPreview(picked)
    setBringBack(false)
    setOpen(true)
  })

  const load = () => {
    if (!confirmed.current || !preview) return
    confirmed.current = false
    void once(async () => {
      await backupFiles!.load(preview, { bringBackDeleted: bringBack, broken })
      setLoaded(true)
    })
  }

  const sheet = (
    <ConfirmSheet
      open={open}
      title={t('backup.loadTitle')}
      summary={preview ? contentsOf(t, preview) : undefined}
      message={[t(preview?.allHere && !preview.deletedHere && !preview.leftOut ? 'backup.allHere' : 'backup.loadMessage'), preview?.leftOut ? t('backup.leftOut', { count: preview.leftOut }) : ''].filter(Boolean).join(' ')}
      confirmLabel={t('backup.load')}
      confirmTestID="backup-load-confirm"
      cancelLabel={t('common.cancel')}
      onConfirm={() => { confirmed.current = true; setOpen(false) }}
      onCancel={() => setOpen(false)}
      onClosed={load}
    >
      {preview?.deletedHere ? (
        <View className="min-h-[44px] flex-row items-center justify-between gap-3">
          <AppText variant="body" className="shrink">{t('backup.bringBack', { count: preview.deletedHere })}</AppText>
          <Toggle value={bringBack} onValueChange={setBringBack} accessibilityLabel={t('backup.bringBack', { count: preview.deletedHere })} />
        </View>
      ) : null}
    </ConfirmSheet>
  )

  return { start, sheet, busy, loaded, failure }
}
