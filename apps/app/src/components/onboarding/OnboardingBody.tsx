import { ScrollView, View } from 'react-native'
import type { ReactNode } from 'react'
import { AppText } from '../ui/Typography'

export interface BodyProps {
  title: string
  subtitle?: string
  children: ReactNode
}

// What a step asks or shows: the question, one line under it, and its content, which scrolls.
export function OnboardingBody({ title, subtitle, children }: BodyProps) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 28 }}>
      <View className="gap-6 pt-6">
        <View className="gap-2">
          <AppText variant="title" headingLevel={1} className="text-[32px] leading-[34px]">{title}</AppText>
          {subtitle ? <AppText variant="body" color="secondary">{subtitle}</AppText> : null}
        </View>
        {children}
      </View>
    </ScrollView>
  )
}
