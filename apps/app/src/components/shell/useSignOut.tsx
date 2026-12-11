import { useState } from 'react'
import { useTranslation } from '@lyftr/shared'
import { ConfirmSheet } from '../ui'
import { LogOut } from '../ui/icons'
import { useAuthStore, useWorkoutSession } from '../../lib/lyftr'
import { useUploadCounts } from '../../lib/pendingUploads'

// Sign out, with a warning first when a workout is in progress or a finished one has not uploaded: it stays on the
// phone and uploads after signing back in to the same account and server. With nothing
// waiting, signing out is as immediate as it always was. Render `sheet` beside the control.
export function useSignOut() {
  const { t } = useTranslation()
  const logout = useAuthStore((s) => s.logout)
  const { waiting, needsFix } = useUploadCounts()
  const live = useWorkoutSession((s) => !!s.session)
  const [open, setOpen] = useState(false)

  const request = () => {
    if (waiting + needsFix > 0 || live) setOpen(true)
    else void logout()
  }

  const outbox = waiting > 0 ? t('outbox.signOutMessage', { count: waiting }) : needsFix > 0 ? t('outbox.signOutFixMessage', { count: needsFix }) : ''
  const message = live ? [t('outbox.signOutSessionMessage'), outbox].filter(Boolean).join(' ') : outbox

  const sheet = (
    <ConfirmSheet
      open={open}
      icon={LogOut}
      title={t('outbox.signOutTitle')}
      message={message}
      confirmLabel={t('outbox.signOutConfirm')}
      cancelLabel={t('outbox.signOutCancel')}
      onConfirm={() => { setOpen(false); void logout() }}
      onCancel={() => setOpen(false)}
    />
  )
  return { request, sheet }
}
