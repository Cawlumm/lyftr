import { useTranslation } from '@lyftr/shared'
import { openExactAlarmSettings } from '../../lib/restAlert'
import { ConfirmSheet } from '../ui/ConfirmSheet'

// Why the rest alert wants Android's "Alarms & reminders", asked once after it is turned on
// (restAlertExactDue). Declined, the alert stays on and may come late.
export function ExactAlarmSheet({ open, onDone }: { open: boolean; onDone: () => void }) {
  const { t } = useTranslation()
  return (
    <ConfirmSheet
      open={open}
      title={t('settings.workout.restAlert.exactTitle')}
      message={t('settings.workout.restAlert.exactWhy')}
      confirmLabel={t('settings.workout.restAlert.exactAllow')}
      cancelLabel={t('workouts.rest.buzz.notNow')}
      onConfirm={() => { openExactAlarmSettings(); onDone() }}
      onCancel={onDone}
    />
  )
}
