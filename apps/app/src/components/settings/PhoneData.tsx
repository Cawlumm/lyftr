import { useRef, useState } from 'react'
import { useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { takeConnectWish, wishToConnect } from '../../lib/connectWish'
import { useAuthStore } from '../../lib/lyftr'
import { AppText, ConfirmSheet, SettingsGroup, SettingsRow } from '../ui'
import { Server } from '../ui/icons'

// The way to an own server for someone whose data is on the phone: out of the phone, its data kept,
// and on to today's sign-in. `title` names the group; without it the rows stand under their page's.
export function PhoneData({ title }: { title?: string }) {
  const { t } = useTranslation()
  const logout = useAuthStore((s) => s.logout)
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const confirmed = useRef(false)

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
      {/* Never a promise about a copy that cannot be made yet. */}
      <AppText variant="caption" color="secondary" className="mb-1">
        {t(backupFiles ? 'settings.phone.keptSaveCopy' : 'settings.phone.kept')}
      </AppText>
      {backupFiles ? (
        <>
          <SettingsRow label={t('settings.phone.save')} description={t('settings.phone.saveSub')} chevron onPress={backupFiles.save} />
          <SettingsRow label={t('settings.phone.load')} description={t('settings.phone.loadSub')} divider chevron onPress={backupFiles.load} />
        </>
      ) : null}
      <SettingsRow label={t('settings.phone.connect')} description={t('settings.phone.connectSub')} divider={!!backupFiles} chevron onPress={() => { setFailed(false); setAsking(true) }} />
      {backupFiles ? <SettingsRow label={t('settings.phone.erase')} destructive divider onPress={backupFiles.erase} /> : null}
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
