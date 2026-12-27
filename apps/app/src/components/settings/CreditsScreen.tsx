import { Linking, Pressable, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText, interactive, SettingsGroup } from '../ui'
import { linkProps } from '../ui/link'
import { useTheme } from '../../theme/useTheme'
import { CREDITS } from './credits'
import { SettingsPage } from './SettingsPage'

// Settings, About, Credits: whose data, pictures and code are in the app, and under what terms.
export function CreditsScreen() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <SettingsPage title={t('settings.credits.title')}>
      {CREDITS.map((c) => (
        <SettingsGroup key={c.id} title={t(`settings.credits.${c.id}.title`)}>
          <View className="pt-3">
            <AppText variant="body">{c.notice === undefined ? t(`settings.credits.${c.id}.text`) : c.notice}</AppText>
            <View className="flex-row flex-wrap gap-x-5">
              {c.links.map(([name, url]) => (
                <Pressable
                  key={url}
                  {...linkProps(url, () => { Linking.openURL(url).catch(() => {}) })}
                  className={`min-h-11 min-w-11 justify-center rounded-lg active:opacity-60 ${interactive('hover:opacity-70')}`}
                >
                  <AppText variant="bodySemibold" style={{ color: colors.teal }}>{name}</AppText>
                </Pressable>
              ))}
            </View>
          </View>
        </SettingsGroup>
      ))}
    </SettingsPage>
  )
}
