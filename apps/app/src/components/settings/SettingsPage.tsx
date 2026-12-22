import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { PageHeader, Screen, scrollBleed } from '../ui'
import { useTabBarInset } from '../shell/barLayout'

/** A page behind Settings that is not a form: back, what it is, and its acts. */
export function SettingsPage({ title, subtitle, back, foot, children }: {
  title?: string
  subtitle?: string
  /** Where Back goes and what it is called, where history is not the way. */
  back?: { onPress: () => void; label: string }
  /** The one main button, at the foot of the page. */
  foot?: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation()
  const barInset = useTabBarInset()
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/settings'))
  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: barInset }}>
        <View className="flex-1 gap-5 py-4">
          <PageHeader back={back ?? { onPress: goBack, label: t('common.goBack') }} />
          {title ? <PageHeader title={title} subtitle={subtitle} /> : null}
          {children}
          {foot ? <View className="mt-auto pt-4">{foot}</View> : null}
        </View>
      </ScrollView>
    </Screen>
  )
}
