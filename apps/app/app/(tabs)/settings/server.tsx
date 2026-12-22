import { useTranslation } from '@lyftr/shared'
import { ServerSection } from '../../../src/components/settings/ServerSection'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'

export default function ServerScreen() {
  const { t } = useTranslation()
  return (
    <SettingsPage title={t('settings.server.title')} subtitle={t('settings.server.subtitle')}>
      <ServerSection page />
    </SettingsPage>
  )
}
