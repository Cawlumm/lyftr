import { useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { create } from 'zustand'
import { useTranslation, type PhoneAccountState } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { takeConnectWish, wishToConnect } from '../../lib/connectWish'
import { useAuthStore } from '../../lib/lyftr'
import { phoneAccount } from '../../lib/phoneAccount'
import { AppText, Button, ConfirmSheet, SettingsGroup, SettingsRow } from '../ui'
import { Server } from '../ui/icons'
import { BackedUpLine } from './BackedUpLine'
import { useSaveCopy } from './useSaveCopy'

const NOBODY = create(() => null)

/** The account this phone is backed up to, or null. */
export function useAccount(): PhoneAccountState | null {
  const state = (phoneAccount?.use ?? NOBODY)() as PhoneAccountState | null
  return state && state.session !== 'none' ? state : null
}

// Where the phone's data is kept, and for a build with no account the ways off it. `children` are
// rows above these, in the same group.
export function PhoneData({ title, children }: { title?: string; children?: ReactNode }) {
  const { t } = useTranslation()
  const logout = useAuthStore((s) => s.logout)
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const confirmed = useRef(false)
  const account = useAccount()
  const [erasing, setErasing] = useState(false)
  const [eraseFailed, setEraseFailed] = useState(false)
  const eraseConfirmed = useRef(false)
  const copy = useSaveCopy()

  // As with connecting: deleting changes the screen, so it waits for the question to have gone.
  const erase = () => {
    if (!eraseConfirmed.current) return
    eraseConfirmed.current = false
    backupFiles!.erase().catch(() => {
      setEraseFailed(true)
      setErasing(true)
    })
  }

  // Leaving waits until the question has gone: Welcome opens a sheet of its own on arrival, and one
  // opened over a sheet still closing is lost on an iPhone.
  const connect = () => {
    if (!confirmed.current) return
    confirmed.current = false
    wishToConnect()
    logout().catch(() => {
      takeConnectWish()
      setFailed(true)
      setAsking(true)
    })
  }

  return (
    <SettingsGroup title={title}>
      {children}
      {phoneAccount ? (
        <View testID="phone-account" collapsable={false}>
          <SettingsRow
            label={t(account?.session === 'ended' && !account.deleting ? 'account.signIn.again' : 'account.title')}
            description={account?.email ?? undefined}
            divider={!!children}
            chevron
            onPress={() => router.navigate('/settings/account')}
          />
        </View>
      ) : null}
      {/* With an account the files are behind it, on its own page. */}
      {account ? <BackedUpLine account={account} /> : backupFiles ? (
        <View testID="backup-page" collapsable={false}>
          {/* Never a promise about a copy that cannot be made yet. */}
          <SettingsRow label={t('settings.phone.backupPage')} description={t('settings.phone.keptSaveCopy')} divider={!!children || !!phoneAccount} chevron href="/settings/backup" onPress={() => router.push('/settings/backup')} />
        </View>
      ) : (
        <AppText variant="caption" color="secondary" className="mb-1">{t('settings.phone.kept')}</AppText>
      )}
      {/* With an account the way out is signing out, which clears the phone; a server is chosen on Welcome. */}
      {phoneAccount ? null : <SettingsRow label={t('settings.phone.connect')} description={t('settings.phone.connectSub')} divider={!!backupFiles} chevron onPress={() => { setFailed(false); setAsking(true) }} />}
      {backupFiles ? (
        <>
          {phoneAccount ? null : (
            <View testID="backup-erase" collapsable={false}>
              <SettingsRow label={t('settings.phone.erase')} destructive divider onPress={() => { setEraseFailed(false); setErasing(true) }} />
            </View>
          )}
          <ConfirmSheet
            open={erasing}
            destructive
            title={t('backup.eraseTitle')}
            message={t('backup.eraseMessage')}
            confirmLabel={t('backup.erase')}
            confirmTestID="backup-erase-confirm"
            cancelLabel={t('common.cancel')}
            error={eraseFailed ? t('backup.eraseFailed') : copy.failed ? t('backup.saveFailed') : undefined}
            onConfirm={() => { eraseConfirmed.current = true; setErasing(false) }}
            onCancel={() => setErasing(false)}
            onClosed={erase}
          >
            <View testID="backup-erase-save" collapsable={false}>
              <Button variant="secondary" title={t(backupFiles.saveHere ? 'settings.phone.saveHere' : 'settings.phone.save')} onPress={() => { void copy.save(!!backupFiles!.saveHere) }} />
            </View>
          </ConfirmSheet>
        </>
      ) : null}
      <ConfirmSheet
        open={asking}
        icon={Server}
        title={t('settings.phone.connectTitle')}
        message={t('settings.phone.connectMessage')}
        confirmLabel={t('settings.phone.connectConfirm')}
        cancelLabel={t('common.cancel')}
        error={failed ? t('auth.welcome.startFailed') : undefined}
        onConfirm={() => { confirmed.current = true; setAsking(false) }}
        onCancel={() => setAsking(false)}
        onClosed={connect}
      />
    </SettingsGroup>
  )
}
