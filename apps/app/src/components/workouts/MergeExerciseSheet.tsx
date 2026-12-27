import { useEffect, useState } from 'react'
import {
  apiErrorMessage, useTranslation,
  type Exercise, type ExerciseMergeResult, type ExerciseUsage,
} from '@lyftr/shared'
import { ConfirmSheet } from '../ui'
import { client } from '../../lib/lyftr'
import { ExercisePicker } from './ExercisePicker'

interface Props {
  source: Exercise
  open: boolean
  onClose: () => void
  onMerged: (result: ExerciseMergeResult) => void
}

// Two steps: pick the exercise to merge into, then a confirm that says exactly what moves (the
// counts come from the server) and that it cannot be undone. A failure stays in the confirm so
// the retry is under the finger that tapped.
export function MergeExerciseSheet({ source, open, onClose, onMerged }: Props) {
  const { t } = useTranslation()
  const [target, setTarget] = useState<Exercise | null>(null)
  const [usage, setUsage] = useState<ExerciseUsage | null>(null)
  const [usageError, setUsageError] = useState<string | null>(null)
  const [usageTry, setUsageTry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // How many workouts would move, said over the picker before one is picked.
  const [mine, setMine] = useState<number | null>(null)
  useEffect(() => {
    setMine(null)
    if (!open) return
    let cancelled = false
    client.exerciseAPI.usage(source.id)
      .then((u) => { if (!cancelled) setMine(u.workouts) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [open, source.id])

  useEffect(() => {
    if (!open) { setTarget(null); setBusy(false); setError(null) }
  }, [open])

  useEffect(() => {
    setUsage(null)
    setUsageError(null)
    if (!open || !target) return
    let cancelled = false
    client.exerciseAPI.usage(source.id, target.id)
      .then((u) => { if (!cancelled) setUsage(u) })
      .catch((err) => { if (!cancelled) setUsageError(apiErrorMessage(err, t('exercises.custom.merge.usageFailed'))) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target, source.id, usageTry])

  const confirm = async () => {
    if (!target || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await client.exerciseAPI.merge(source.id, target.id)
      onMerged(result)
    } catch (err) {
      setError(apiErrorMessage(err, t('exercises.custom.merge.failed')))
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  if (!target) {
    return (
      <ExercisePicker
        selectedIds={[source.id]}
        title={t('exercises.custom.merge.pickerTitle')}
        subtitle={mine === null ? t('exercises.custom.merge.pickerSubtitle') : t('exercises.custom.merge.pickerSubtitleCount', { from: source.name, workouts: t('exercises.custom.merge.workouts', { count: mine }) })}
        allowCreate={false}
        onSelect={setTarget}
        onClose={onClose}
      />
    )
  }

  const message = usage
    ? [
        t('exercises.custom.merge.body', {
          from: source.name,
          into: target.name,
          workouts: t('exercises.custom.merge.workouts', { count: usage.workouts }),
          programDays: t('exercises.custom.merge.programDays', { count: usage.program_days }),
        }),
        ...(usage.shared_program_days ? [t('exercises.custom.merge.combined', { count: usage.shared_program_days, into: target.name })] : []),
        t('exercises.custom.merge.final', { from: source.name }),
      ].join(' ')
    : usageError
      ? t('exercises.custom.merge.final', { from: source.name })
      : t('exercises.custom.merge.counting')
  // Without the counts there is nothing honest to confirm, so the button retries fetching them
  // rather than sitting disabled under a "Counting…" that will never finish.
  const countsFailed = !usage && !!usageError

  return (
    <ConfirmSheet
      open
      title={t('exercises.custom.merge.confirmTitle', { name: target.name })}
      message={message}
      confirmLabel={countsFailed ? t('common.tryAgain') : t('exercises.custom.merge.confirm')}
      busy={busy}
      confirmDisabled={!usage && !countsFailed}
      error={error ?? usageError ?? undefined}
      onConfirm={() => { if (countsFailed) setUsageTry((n) => n + 1); else void confirm() }}
      onCancel={() => setTarget(null)}
    />
  )
}
