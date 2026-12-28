import { View } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from '@lyftr/shared'
import { SettingsPage } from '../settings/SettingsPage'
import { AppText, SettingsGroup } from '../ui'

// Behind "How it works" on the first workout. It says only what the code does: the plan's rules are
// backend/stores/starter_tables.go (phone/starterPlan.ts), the suggestions phone/progressedTarget.ts
// and the filled sets utils/lastSets.ts.
const PARTS = [
  { title: 'onboarding.how.planTitle', lines: ['onboarding.how.answers', 'onboarding.how.days', 'onboarding.how.sets', 'onboarding.how.weights'] },
  { title: 'onboarding.how.nextTitle', lines: ['onboarding.how.suggest', 'onboarding.how.accept', 'onboarding.how.lastTime'] },
  { title: 'onboarding.how.goodTitle', lines: ['onboarding.how.advice'] },
] as const

export function HowItWorks() {
  const { t } = useTranslation()
  const { bottom } = useSafeAreaInsets()
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))
  return (
    <SettingsPage title={t('onboarding.how.title')} back={{ onPress: back, label: t('common.goBack') }}>
      {PARTS.map((part) => (
        <SettingsGroup key={part.title} title={t(part.title)}>
          <View className="gap-3 pt-2">
            {part.lines.map((line) => <AppText key={line} variant="body">{t(line)}</AppText>)}
          </View>
        </SettingsGroup>
      ))}
      {/* The page stands outside the tabs, so nothing else keeps it off the bottom edge. */}
      <View testID="how-foot" style={{ height: bottom }} />
    </SettingsPage>
  )
}
