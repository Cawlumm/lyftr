import { useTranslation } from '@lyftr/shared'
import { ExportSection } from '../../../src/components/settings/ExportSection'
import { RestoreSection } from '../../../src/components/settings/RestoreSection'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'

export default function TakeEverythingOutScreen() {
  const { t } = useTranslation()
  return (
    <SettingsPage title={t('settings.data.export.takeOut')} subtitle={t('settings.data.subtitle')}>
      <ExportSection />
      <RestoreSection />
    </SettingsPage>
  )
}
