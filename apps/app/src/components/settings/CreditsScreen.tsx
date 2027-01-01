import { Platform, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText, SettingsGroup } from '../ui'
import { CREDITS } from './credits'
import { OutsideLinks } from './OutsideLinks'
import { SettingsPage } from './SettingsPage'

// Settings, About, Credits: whose data, pictures and code are in the app, and under what terms.
export function CreditsScreen() {
  const { t } = useTranslation()
  return (
    <SettingsPage title={t('settings.credits.title')}>
      {CREDITS.map((c) => (
        <SettingsGroup key={c.id} title={t(`settings.credits.${c.id}.title`)}>
          <View className="pt-3">
            <AppText variant="body">{c.notice === undefined ? t(c.id === 'exercises' && Platform.OS !== 'web' ? 'settings.credits.exercises.onPhone' : `settings.credits.${c.id}.text`) : c.notice}</AppText>
            <OutsideLinks links={c.links} />
          </View>
        </SettingsGroup>
      ))}
    </SettingsPage>
  )
}
