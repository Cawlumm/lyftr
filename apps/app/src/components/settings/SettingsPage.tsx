import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { PageHeader, Screen, scrollBleed } from '../ui'
import { useTabBarInset } from '../shell/barLayout'

/** A page behind Settings that is not a form: back, what it is, and its acts. */
export function SettingsPage({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { t } = useTranslation()
  const barInset = useTabBarInset()
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'))
  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: barInset }}>
        <View className="gap-5 py-4">
          <PageHeader back={{ onPress: back, label: t('common.goBack') }} />
          <PageHeader title={title} subtitle={subtitle} />
          {children}
        </View>
      </ScrollView>
    </Screen>
  )
}
