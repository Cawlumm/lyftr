import { router, type Href } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { RotateCcw, Star } from '../ui/icons'
import { SettingsGroup, SettingsRow } from '../ui'
import { useSettingsStore } from '../../lib/lyftr'
import { useOnPhone } from '../../lib/onPhone'

export function DeveloperSettingsGroup() {
  const { t } = useTranslation()
  // With no server there is no account for a "new account" to be.
  const onPhone = useOnPhone()
  const replay = useSettingsStore((s) => s.setDebugReplayOnboarding)
  return (
    <SettingsGroup title={t('settings.developer.title')}>
      <SettingsRow
        icon={RotateCcw}
        tint="muted"
        label={t('settings.developer.replayOnboarding.label')}
        description={t(onPhone ? 'settings.phone.replayDetail' : 'settings.developer.replayOnboarding.detail')}
        chevron
        onPress={() => replay(true)}
      />
      <SettingsRow
        icon={Star}
        tint="muted"
        label={t('settings.developer.paidFlow.label')}
        description={t('settings.developer.paidFlow.detail')}
        divider
        chevron
        onPress={() => router.push('/try' as Href)}
      />
    </SettingsGroup>
  )
}
