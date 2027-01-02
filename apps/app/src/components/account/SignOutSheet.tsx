import { useEffect, useId, useRef, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { leavePhone, useStillSaving, useWorkoutRunning } from '../../lib/leavePhone'
import { phoneAccount } from '../../lib/phoneAccount'
import { PurchaseStillOpen } from '../pro/BillingNotes'
import { Alert, AppText, Sheet, SheetButton, SheetHead } from '../ui'

const ASK_AGAIN_MS = 4_000

/** Signing out clears the phone, so what is nowhere else is named first, with a way to keep it. */
export function SignOutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const messageId = useId()
  const { session, waiting, refused, photos, photosOn, problem, deleting } = phoneAccount!.use()
  const saving = useStillSaving()
  const running = useWorkoutRunning()
  const unsent = waiting + refused + saving
  // The session could not be read: whether all of it is in the account cannot be said.
  const unread = session === 'none'
  // Also what this phone hears when the account was deleted on another one: nothing may come back then.
  const ended = session === 'ended'
  // Asking again changes nothing about these: a file is the only other copy.
  const stuck = problem === 'lapsed' || problem === 'full' || problem === 'clock' || (refused > 0 && !waiting && !saving)
  // A file holds no photos, so it is no way out when nothing else waits.
  const onlyPhotos = stuck && photos > 0 && photos === unsent
  const photoText = photos ? t('account.signOut.photos', { count: photos }) : ''
  const [backingUp, setBackingUp] = useState(false)
  // What is done once the sheet has gone: leaving changes the screen under it.
  const then = useRef<(() => void) | null>(null)
  const close = (next?: () => void) => { then.current = next ?? null; setBackingUp(false); onClose() }
  const leave = () => close(() => { void leavePhone() })
  const save = useAsyncAction(() => backupFiles!.save(t('backup.shareTitle')), t('backup.saveFailed'))

  // Kept up to date while it is asked: often there is nothing left to warn about.
  useEffect(() => {
    if (open && session === 'in') void phoneAccount!.now()
    if (open && unread) void phoneAccount!.hydrate?.()
  }, [open, session, unread])
  useEffect(() => {
    if (!open || !backingUp) return
    if (!unsent && session === 'in') { leave(); return }
    if (stuck || session !== 'in') { setBackingUp(false); return }
    const timer = setInterval(() => { void phoneAccount!.now() }, ASK_AGAIN_MS)
    return () => clearInterval(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, backingUp, unsent, stuck, session])

  const message = running ? t('account.signOut.workoutText')
    : unread ? t('account.signOut.unreadText')
    : backingUp ? t('account.signOut.waitingNow')
      : !unsent ? t(deleting || ended ? 'account.maybeGone.clearText' : 'account.signOut.text')
        : onlyPhotos ? photoText : t(stuck ? 'account.signOut.stuckText' : 'account.signOut.waitingText')
  const aboutPhotos = !(stuck || unread || ended) || message === photoText ? '' : photoText || (photosOn && ended ? t('settings.phone.noPhotos') : '')
  return (
    <Sheet
      open={open}
      onClose={() => close()}
      onClosed={() => { const next = then.current; then.current = null; next?.() }}
      haptic={unsent || running || unread ? 'warning' : 'selection'}
      labelledBy={titleId}
      describedBy={messageId}
      width="sm"
    >
      <SheetHead title={t('account.signOut.ask')} titleId={titleId} />
      <View className="px-[22px]">
        <View nativeID={messageId} className="mb-5" accessibilityLiveRegion="polite">
          {running ? <AppText variant="bodySemibold" className="mb-1">{t('account.signOut.workout')}</AppText> : null}
          {unsent ? <AppText variant="bodySemibold" className="mb-1">{t('account.signOut.waiting', { count: unsent })}</AppText> : null}
          <PurchaseStillOpen asked={open} />
          <AppText variant="body" color="secondary">{message}</AppText>
          {aboutPhotos ? <AppText variant="body" color="secondary" className="mt-2">{aboutPhotos}</AppText> : null}
        </View>
        {save.error ? <Alert variant="error" size="compact" className="mb-4">{save.error}</Alert> : null}
        <View className="gap-1.5">
          {running ? <SheetButton variant="primary" label={t('account.signOut.toWorkout')} onPress={() => close(() => router.navigate('/workouts/active'))} />
            : unread ? <SheetButton variant="primary" label={t('settings.phone.save')} disabled={save.busy} onPress={() => { void save.run() }} />
            : !unsent ? <SheetButton variant="primary" label={t('account.signOut.title')} onPress={leave} />
              : session !== 'in' ? <SheetButton variant="primary" label={t('account.signIn.again')} onPress={() => close(() => router.push('/settings/account/sign-in'))} />
                : onlyPhotos ? null
                : stuck ? <SheetButton variant="primary" label={t('settings.phone.save')} disabled={save.busy} onPress={() => { void save.run() }} />
                  : backingUp ? null
                    : <SheetButton variant="primary" label={t('account.signOut.backUp')} onPress={() => { setBackingUp(true); void phoneAccount!.now() }} />}
          {ended && !running ? <SheetButton variant="neutral" label={t('settings.phone.save')} disabled={save.busy} onPress={() => { void save.run() }} /> : null}
          {unsent || running || unread ? <SheetButton variant="lose" label={t('account.signOut.lose')} onPress={leave} /> : null}
          <SheetButton variant="muted" label={t('common.cancel')} onPress={() => close()} />
        </View>
      </View>
    </Sheet>
  )
}
