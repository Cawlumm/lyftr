import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { formatDay, instantToDay, useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { useLoadBackup } from '../backup/useLoadBackup'
import { Alert, AppText, SettingsGroup, SettingsRow } from '../ui'
import { useAccount } from './PhoneData'
import { SettingsPage } from './SettingsPage'
import { useSaveCopy } from './useSaveCopy'

// The phone's own backup files: made, and loaded again. One page, for with and without an account.
export function BackupScreen() {
  const { t } = useTranslation()
  const files = useLoadBackup()
  const account = useAccount()
  const [lastSaved, setLastSaved] = useState<{ at: string; here: boolean } | null>(null)
  const read = useCallback(async () => { setLastSaved(await backupFiles!.lastSaved()) }, [])
  const { save, failed, savedHere } = useSaveCopy(read)

  useEffect(() => { read().catch(() => {}) }, [read, files.loaded])

  // No line of text stands above the first row.
  const bare = !!account && !lastSaved && !account.photosOn

  return (
    <SettingsPage title={t('settings.phone.backupPage')}>
      <SettingsGroup>
        {account && !lastSaved ? null : <AppText variant="caption" color="muted" className="mb-1">
          {lastSaved ? t(lastSaved.here ? 'settings.phone.lastSavedHere' : 'settings.phone.lastSaved', { date: formatDay(instantToDay(lastSaved.at), 'monthDayYear') }) : t('settings.phone.neverSaved')}
        </AppText>}
        {account?.photosOn ? <AppText variant="caption" color="muted" className="mb-1">{t('settings.phone.noPhotos')}</AppText> : null}
        {backupFiles!.saveHere ? (
          <View testID="backup-save-here" collapsable={false}>
            <SettingsRow label={t('settings.phone.saveHere')} description={t('settings.phone.saveHereSub')} divider={bare} chevron onPress={() => { void save(true) }} />
          </View>
        ) : null}
        <View testID="backup-save" collapsable={false}>
          <SettingsRow label={t('settings.phone.save')} description={t('settings.phone.saveSub')} divider={!!backupFiles!.saveHere || bare} chevron onPress={() => { void save() }} />
        </View>
        <View testID="backup-load" collapsable={false}>
          <SettingsRow label={t('settings.phone.load')} description={t('settings.phone.loadSub')} divider chevron onPress={() => { void files.start() }} />
        </View>
        {files.busy ? <AppText variant="caption" color="secondary" accessibilityLiveRegion="polite">{t('common.loading')}</AppText> : null}
        {files.loaded ? <Alert variant="success" size="compact">{t('backup.loaded')}</Alert> : null}
        {files.failure ? <Alert variant="error" size="compact">{t(files.failure)}</Alert> : null}
        {savedHere ? <Alert variant="success" size="compact">{t('backup.savedHere')}</Alert> : null}
        {failed ? <Alert variant="error" size="compact">{t('backup.saveFailed')}</Alert> : null}
      </SettingsGroup>
      {files.sheet}
    </SettingsPage>
  )
}
