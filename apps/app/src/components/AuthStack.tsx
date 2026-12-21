import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { AuthBrand } from './auth/AuthBrand'
import { AuthFrame } from './auth/AuthFrame'
import { KeyboardAvoid } from './ui/KeyboardAvoid'
import { AppText } from './ui/Typography'

// The phone sign-in layout, on native and on narrow web (AuthScaffold picks it): the brand mark,
// the title, one line under it and the form, in the same frame the welcome and onboarding
// screens use. iOS has no KeyboardAvoidingView: its 'padding' behaviour fights the ScrollView's
// own keyboard auto-scroll there and can bounce the tapped input out from under the touch, so the
// ScrollView insets itself through automaticallyAdjustKeyboardInsets. That prop does nothing on
// Android, where the edge-to-edge window does not resize, hence KeyboardAvoid (androidOnly).
export function AuthStack({ heading, subtitle, children }: { heading: string; subtitle: string; children: ReactNode }) {
  return (
    <AuthFrame>
      <KeyboardAvoid androidOnly>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View className="gap-2 pt-8">
            <AuthBrand />
            <AppText variant="title" headingLevel={1} className="mt-4 text-[32px] leading-[34px]">{heading}</AppText>
            <AppText variant="body" color="secondary">{subtitle}</AppText>
          </View>
          {children}
        </ScrollView>
      </KeyboardAvoid>
    </AuthFrame>
  )
}
