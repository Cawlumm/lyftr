import { useTranslation } from '@lyftr/shared'
import { RotateCcw } from '../ui/icons'
import { SettingsGroup, SettingsRow } from '../ui'
import { useSettingsStore } from '../../lib/lyftr'

export function DeveloperSettingsGroup() {
  const { t } = useTranslation()
  const replay = useSettingsStore((s) => s.setDebugReplayOnboarding)
  return (
    <SettingsGroup title={t('settings.developer.title')}>
      <SettingsRow
        icon={RotateCcw}
        tint="muted"
        label={t('settings.developer.replayOnboarding.label')}
        description={t('settings.developer.replayOnboarding.detail')}
        chevron
        onPress={() => replay(true)}
      />
    </SettingsGroup>
  )
}
