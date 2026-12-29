import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { shortExerciseName, apiErrorMessage, trackingTypeOf, useTranslation, type Exercise, type TrackingType } from '@lyftr/shared'
import { Timer } from '../ui/icons'
import { AppText, ConfirmSheet, IconTileGroup } from '../ui'
import { interactive, TOUCH_MIN } from '../ui/interaction'
import { client } from '../../lib/lyftr'
import { TRACKING_TYPE_OPTIONS } from './exerciseOptions'

interface Props {
  exercise: Exercise
  open: boolean
  onClose: () => void
  onChanged: (exercise: Exercise) => void
}

// Changes how a catalog exercise is tracked for the signed-in user only. A failure stays in the
// sheet, under the button that was tapped, so the retry is right there.
export function TrackingTypeSheet({ exercise, open, onClose, onChanged }: Props) {
  const { t } = useTranslation()
  const current = trackingTypeOf(exercise)
  const [choice, setChoice] = useState<TrackingType>(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) { setChoice(current); setError(null); setBusy(false) }
  }, [open, current])

  const run = async (change: () => Promise<Exercise>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onChanged(await change())
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, t('exercises.tracking.failed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ConfirmSheet
      open={open}
      icon={Timer}
      title={t('exercises.tracking.sheetTitle')}
      message={shortExerciseName(exercise.name)}
      confirmLabel={t('common.save')}
      busyLabel={t('common.saving')}
      busy={busy}
      confirmDisabled={choice === current}
      error={error ?? undefined}
      onConfirm={() => { void run(() => client.exerciseAPI.setTrackingType(exercise.id, choice)) }}
      onCancel={onClose}
    >
      <View className="gap-2">
        <AppText variant="caption" color="muted">{t('exercises.tracking.scope')}</AppText>
        <IconTileGroup
          label={t('exercises.tracking.label')}
          options={TRACKING_TYPE_OPTIONS.map((o) => ({ value: o.value, icon: o.icon, label: t(o.labelKey) }))}
          value={choice}
          onChange={setChoice}
        />
        {exercise.tracking_type_overridden ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => { void run(() => client.exerciseAPI.clearTrackingType(exercise.id)) }}
            style={{ minHeight: TOUCH_MIN }}
            className={`items-center justify-center rounded-xl active:opacity-70 ${busy ? 'opacity-40' : ''} ${interactive('hover:bg-surface-muted')}`}
          >
            <AppText variant="bodySemibold" color="brand">{t('exercises.tracking.reset')}</AppText>
          </Pressable>
        ) : null}
      </View>
    </ConfirmSheet>
  )
}
