import { accountRestore, useTranslation } from '@lyftr/shared'
import { ExportSection } from '../../../src/components/settings/ExportSection'
import { RestoreSection } from '../../../src/components/settings/RestoreSection'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'
import { useServerInfo } from '../../../src/lib/lyftr'

export default function TakeEverythingOutScreen() {
  const { t } = useTranslation()
  const back = accountRestore(useServerInfo())
  return (
    <SettingsPage title={t(back ? 'settings.data.title' : 'settings.data.export.takeOut')} subtitle={t('settings.data.subtitle')}>
      <ExportSection />
      <RestoreSection />
    </SettingsPage>
  )
}
