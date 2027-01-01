import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useAsyncAction, useTranslation, type SocialProvider } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { leavePhone, useAppleLeft, useStillSaving } from '../../lib/leavePhone'
import { phoneAccount } from '../../lib/phoneAccount'
import { askProvider } from '../../lib/socialSignIn'
import { PurchaseStillOpen, StillBilled } from '../pro/BillingNotes'
import { BackedUpLine } from '../settings/BackedUpLine'
import { SettingsPage } from '../settings/SettingsPage'
import { Alert, AppText, Button, ConfirmSheet, PasswordField, SettingsGroup, SettingsRow } from '../ui'
import { Trash2 } from '../ui/icons'
import { SignOutSheet } from './SignOutSheet'
import { useAsk } from './useAccountForm'
import { useProof } from './useProof'

/** Whose account the phone is kept in, how far it is, and the ways out of it. */
export function AccountState() {
  const { t } = useTranslation()
  const account = phoneAccount!.use()
  const { session, email, waiting, problem } = account
  const ended = session === 'ended'
  // Signing in again may be impossible, and signing out brings nothing back.
  const maybeGone = ended && account.deleting
  const saving = useStillSaving()
  // Only then may the page say that signing out loses nothing.
  const allThere = session === 'in' && !waiting && !account.refused && !saving && !problem
  const [clearing, setClearing] = useState(false)
  const clear = useRef(false)
  const [leaving, setLeaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [password, setPassword] = useState('')
  const now = useAsyncAction(() => phoneAccount!.now(), '')
  const { methods, prove } = useProof()
  // Erased as soon as the service has confirmed: nothing waits for a tap.
  const removed = (told: boolean) => { if (!told) useAppleLeft.setState({ left: true }); return leavePhone() }
  const gone = useRef<{ told: boolean } | null>(null)
  const remove = useAsyncAction(async () => {
    gone.current = { told: await phoneAccount!.deleteAccount({ current_password: password }) }
    setDeleting(false)
  }, t('settings.deleteAccount.failed'))

  // With a provider the sign-in comes over everything, so the question has to have closed first.
  const [proof, setProof] = useState<SocialProvider | null>(null)
  const confirmed = useRef(false)
  const provider = useAsk()
  const removeWith = () => provider.run(async () => {
    const social = await askProvider(proof!)
    if (social) await removed(await phoneAccount!.deleteAccount({ social }))
  })
  const [noProof, setNoProof] = useState(false)
  const askToDelete = () => provider.run(async () => {
    setNoProof(false)
    const { password: has, by } = await prove()
    if (!has && !by) return setNoProof(true)
    remove.reset()
    setPassword('')
    setProof(by)
    setDeleting(true)
  })
  const setFirst = () => provider.run(async () => {
    const { by } = await prove()
    router.push({ pathname: '/settings/account/password', params: { with: by ?? '' } })
  })
  // With the session gone no deletion can be asked: the page says to sign in again instead.
  useEffect(() => {
    if (!ended) return
    setDeleting(false)
    setPassword('')
  }, [ended])
  // Wherever a file is offered as the copy to keep.
  const noPhotos = account.photosOn ? ` ${t('settings.phone.noPhotos')}` : ''
  const said = ended ? null : provider.said
  const failed = useRef<() => void>(() => {})
  const start = (what: () => Promise<void>) => { failed.current = () => { void what() }; void what() }
  const save = useAsyncAction(() => backupFiles!.save(t('backup.shareTitle')), t('backup.saveFailed'))

  return (
    <SettingsPage title={t('account.title')} subtitle={email ?? undefined}>
      <SettingsGroup title={t('account.copy')}>
        <BackedUpLine account={account} />
        {maybeGone ? <AppText variant="body" color="secondary">{t('account.maybeGone.text')}</AppText> : null}
        {ended ? (
          <View className="mt-3"><Button variant={maybeGone ? 'secondary' : 'primary'} title={t('account.signIn.again')} onPress={() => router.push('/settings/account/sign-in')} /></View>
        ) : waiting > 0 || account.photosRefused > 0 || problem ? (
          <View className="mt-3"><Button variant="secondary" title={t('account.now')} loading={now.busy} onPress={() => { void now.run() }} /></View>
        ) : null}
      </SettingsGroup>
      <SettingsGroup>
        <View testID="backup-page" collapsable={false}>
          <SettingsRow label={t('settings.phone.backupPage')} chevron onPress={() => router.push('/settings/backup')} />
        </View>
        {maybeGone ? <SettingsRow label={t('account.maybeGone.clear')} destructive divider chevron onPress={() => setClearing(true)} /> : (
          <SettingsRow label={t('account.signOut.title')} description={allThere ? t('account.signOut.sub') : undefined} divider chevron onPress={() => setLeaving(true)} />
        )}
        {!ended && methods?.password ? (
          <>
            <SettingsRow label={t('settings.account.email.label')} value={email ?? '—'} divider chevron href="/settings/account/change-email" onPress={() => router.push('/settings/account/change-email')} />
            <SettingsRow label={t('settings.account.password.label')} description={t('settings.account.password.description')} divider chevron href="/settings/account/change-password" onPress={() => router.push('/settings/account/change-password')} />
          </>
        ) : null}
        {!ended && methods && !methods.password ? (
          <SettingsRow
            label={t('account.setPassword.title')}
            description={t('account.setPassword.row', { provider: methods.social.map((m) => t(`account.social.names.${m.provider}`)).join(', ') })}
            divider
            chevron
            onPress={() => start(setFirst)}
          />
        ) : null}
        {ended ? null : <SettingsRow label={t('settings.deleteAccount.label')} divider destructive chevron onPress={() => start(askToDelete)} />}
      </SettingsGroup>
      {ended && !maybeGone ? <AppText variant="caption" color="secondary">{t('account.deleteNeedsSignIn')}</AppText> : null}
      {said || (noProof && !ended) ? <Alert variant="error">{said ?? t('account.deleteNeedsPassword')}</Alert> : null}
      {said ? <Button variant="secondary" title={t('common.tryAgain')} onPress={() => failed.current()} /> : null}

      <ConfirmSheet
        open={clearing}
        icon={Trash2}
        destructive
        title={t('account.maybeGone.ask')}
        message={`${t('account.maybeGone.clearText')}${noPhotos}`}
        confirmLabel={t('account.maybeGone.clear')}
        error={save.error}
        onConfirm={() => { clear.current = true; setClearing(false) }}
        onCancel={() => setClearing(false)}
        onClosed={() => { if (clear.current) void leavePhone() }}
      >
        <Button variant="ghost" title={t('settings.phone.save')} loading={save.busy} onPress={() => { void save.run() }} />
      </ConfirmSheet>
      <SignOutSheet open={leaving} onClose={() => setLeaving(false)} />
      <ConfirmSheet
        open={deleting}
        icon={Trash2}
        destructive
        title={t('settings.deleteAccount.sheetTitle')}
        message={`${t('account.deleteText')}${noPhotos}${proof ? ` ${t('account.deleteWith', { provider: t(`account.social.names.${proof}`) })}` : ''}`}
        confirmLabel={t('settings.deleteAccount.confirm')}
        busyLabel={t('common.deleting')}
        busy={remove.busy}
        confirmDisabled={!proof && !password}
        error={remove.error ?? save.error}
        onConfirm={() => { if (proof) { confirmed.current = true; setDeleting(false) } else void remove.run() }}
        onCancel={() => { setDeleting(false); setPassword('') }}
        onClosed={() => {
          if (gone.current) void removed(gone.current.told)
          else if (confirmed.current) { confirmed.current = false; void removeWith() }
        }}
      >
        <PurchaseStillOpen asked={deleting} />
        <StillBilled />
        {proof ? null : <PasswordField id="account-delete-password" label={t('settings.account.password.current')} value={password} onChangeText={setPassword} textContentType="password" />}
        <View className={proof ? '' : 'mt-3'}><Button variant="ghost" title={t('settings.phone.save')} loading={save.busy} onPress={() => { void save.run() }} /></View>
      </ConfirmSheet>
    </SettingsPage>
  )
}
