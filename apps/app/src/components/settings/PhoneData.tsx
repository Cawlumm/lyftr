import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { create } from 'zustand'
import { formatDay, instantToDay, useTranslation, type PhoneAccountState } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { takeConnectWish, wishToConnect } from '../../lib/connectWish'
import { useAuthStore } from '../../lib/lyftr'
import { phoneAccount } from '../../lib/phoneAccount'
import { useLoadBackup } from '../backup/useLoadBackup'
import { Alert, AppText, Button, ConfirmSheet, SettingsGroup, SettingsRow } from '../ui'
import { Server } from '../ui/icons'
import { BackedUpLine } from './BackedUpLine'

const NOBODY = create(() => null)

/** The account this phone is backed up to, or null. */
function useAccount(): PhoneAccountState | null {
  const state = (phoneAccount?.use ?? NOBODY)() as PhoneAccountState | null
  return state && state.session !== 'none' ? state : null
}

// The way to an own server for someone whose data is on the phone: out of the phone, its data kept,
// and on to today's sign-in. `title` names the group; without it the rows stand under their page's.
export function PhoneData({ title }: { title?: string }) {
  const { t } = useTranslation()
  const logout = useAuthStore((s) => s.logout)
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const confirmed = useRef(false)
  const files = useLoadBackup()
  const account = useAccount()
  const [lastSaved, setLastSaved] = useState<{ at: string; here: boolean } | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [eraseFailed, setEraseFailed] = useState(false)
  const eraseConfirmed = useRef(false)
  const saving = useRef(false)

  useEffect(() => {
    let gone = false
    backupFiles?.lastSaved().then((at) => { if (!gone) setLastSaved(at) }).catch(() => {})
    return () => { gone = true }
  }, [files.loaded])

  const [savedHere, setSavedHere] = useState(false)

  const save = async (here = false) => {
    if (saving.current) return
    saving.current = true
    setSaveFailed(false)
    setSavedHere(false)
    try {
      if (here) setSavedHere(await backupFiles!.saveHere!())
      else await backupFiles!.save(t('backup.shareTitle'))
      setLastSaved(await backupFiles!.lastSaved())
    } catch {
      setSaveFailed(true)
    } finally {
      saving.current = false
    }
  }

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
      {account ? <BackedUpLine account={account} /> : (
        // Never a promise about a copy that cannot be made yet.
        <AppText variant="caption" color="secondary" className="mb-1">
          {t(backupFiles ? 'settings.phone.keptSaveCopy' : 'settings.phone.kept')}
        </AppText>
      )}
      {backupFiles ? (
        <>
          {account && !lastSaved ? null : <AppText variant="caption" color="muted" className="mb-1">
            {lastSaved ? t(lastSaved.here ? 'settings.phone.lastSavedHere' : 'settings.phone.lastSaved', { date: formatDay(instantToDay(lastSaved.at), 'monthDayYear') }) : t('settings.phone.neverSaved')}
          </AppText>}
          {backupFiles.saveHere ? (
            <View testID="backup-save-here" collapsable={false}>
              <SettingsRow label={t('settings.phone.saveHere')} description={t('settings.phone.saveHereSub')} chevron onPress={() => { void save(true) }} />
            </View>
          ) : null}
          <View testID="backup-save" collapsable={false}>
            <SettingsRow label={t('settings.phone.save')} description={t('settings.phone.saveSub')} divider={!!backupFiles.saveHere} chevron onPress={() => { void save() }} />
          </View>
          <View testID="backup-load" collapsable={false}>
            <SettingsRow label={t('settings.phone.load')} description={t('settings.phone.loadSub')} divider chevron onPress={() => { void files.start() }} />
          </View>
          {files.busy ? <AppText variant="caption" color="secondary" accessibilityLiveRegion="polite">{t('common.loading')}</AppText> : null}
          {files.loaded ? <Alert variant="success" size="compact">{t('backup.loaded')}</Alert> : null}
          {files.failure ? <Alert variant="error" size="compact">{t(files.failure)}</Alert> : null}
          {savedHere ? <Alert variant="success" size="compact">{t('backup.savedHere')}</Alert> : null}
          {saveFailed ? <Alert variant="error" size="compact">{t('backup.saveFailed')}</Alert> : null}
        </>
      ) : null}
      <SettingsRow label={t('settings.phone.connect')} description={t('settings.phone.connectSub')} divider={!!backupFiles} chevron onPress={() => { setFailed(false); setAsking(true) }} />
      {title ? <SettingsRow label={t('onboarding.plan.howItWorks')} divider chevron href="/how-it-works" onPress={() => router.push('/how-it-works')} /> : null}
      {backupFiles ? (
        <>
          <View testID="backup-erase" collapsable={false}>
            <SettingsRow label={t('settings.phone.erase')} destructive divider onPress={() => { setEraseFailed(false); setErasing(true) }} />
          </View>
          {files.sheet}
          <ConfirmSheet
            open={erasing}
            destructive
            title={t('backup.eraseTitle')}
            message={t(!account ? 'backup.eraseMessage' : account.waiting || account.refused || !account.at ? 'backup.eraseMessageWaiting' : 'backup.eraseMessageAccount')}
            confirmLabel={t('backup.erase')}
            confirmTestID="backup-erase-confirm"
            cancelLabel={t('common.cancel')}
            error={eraseFailed ? t('backup.eraseFailed') : saveFailed ? t('backup.saveFailed') : undefined}
            onConfirm={() => { eraseConfirmed.current = true; setErasing(false) }}
            onCancel={() => setErasing(false)}
            onClosed={erase}
          >
            <View testID="backup-erase-save" collapsable={false}>
              <Button variant="secondary" title={t(backupFiles.saveHere ? 'settings.phone.saveHere' : 'settings.phone.save')} onPress={() => { void save(!!backupFiles!.saveHere) }} />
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
