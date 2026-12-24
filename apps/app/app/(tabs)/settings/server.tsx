import { useTranslation } from '@lyftr/shared'
import { ServerSection } from '../../../src/components/settings/ServerSection'
import { SettingsPage } from '../../../src/components/settings/SettingsPage'
import { useOnPhone } from '../../../src/lib/onPhone'

export default function ServerScreen() {
  const { t } = useTranslation()
  const onPhone = useOnPhone()
  return (
    <SettingsPage title={t(onPhone ? 'settings.phone.connect' : 'settings.server.title')} subtitle={onPhone ? undefined : t('settings.server.subtitle')}>
      <ServerSection page />
    </SettingsPage>
  )
}
