import { useTranslation } from '@lyftr/shared'
import { ImportSection } from '../../../src/components/settings/ImportSection'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'

export default function BringWorkoutsInScreen() {
  const { t } = useTranslation()
  return (
    <SettingsPage title={t('settings.data.import.bring.title')} subtitle={t('settings.data.import.bring.subtitle')}>
      <ImportSection />
    </SettingsPage>
  )
}
