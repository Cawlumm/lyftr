import { formatDate, instantToDay, todayStr, useTranslation, type PhoneAccountState, type Translate } from '@lyftr/shared'
import { AppText } from '../ui'

/** When everything here was last in the account, in words. */
const since = (t: Translate, at: string) => {
  const time = formatDate(new Date(at), 'time')
  return instantToDay(at) === todayStr()
    ? t('settings.phone.backedUpToday', { time })
    : t('settings.phone.backedUpOn', { day: formatDate(new Date(at), 'monthDay'), time })
}

/** One line on where the account stands, never an alarm: what is logged is on the phone either way. */
export function backedUpText(t: Translate, { session, at, problem, deleting }: PhoneAccountState): string {
  if (session === 'ended') return t(deleting ? 'account.maybeGone.line' : 'settings.phone.signInAgain')
  // Not read yet: when it was last all there says nothing about now.
  if (session === 'none') return t('settings.phone.backingUp')
  const last = at && since(t, at)
  if (problem === null) return last || t('settings.phone.backingUp')
  const why = t(`settings.phone.backupWaits.${problem}`)
  return problem !== 'lapsed' && last ? `${why} ${last}` : why
}

export function BackedUpLine({ account }: { account: PhoneAccountState }) {
  const { t } = useTranslation()
  return (
    <>
      <AppText variant="caption" color="secondary" className="mb-1" testID="backed-up" accessibilityLiveRegion="polite">{backedUpText(t, account)}</AppText>
      {account.refused ? <AppText variant="caption" color="secondary" className="mb-1">{t('settings.phone.notBackedUp', { count: account.refused })}</AppText> : null}
    </>
  )
}
