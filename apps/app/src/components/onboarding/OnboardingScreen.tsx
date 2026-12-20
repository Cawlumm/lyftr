import { Text, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'

// Placeholder until the step flow lands; the route gate is what this proves.
export function OnboardingScreen() {
  const { t } = useTranslation()
  return (
    <View className="flex-1 items-center justify-center bg-surface-base px-6">
      <Text accessibilityRole="header" className="text-center text-2xl font-bold text-tx-primary">
        {t('onboarding.goal.title')}
      </Text>
    </View>
  )
}
