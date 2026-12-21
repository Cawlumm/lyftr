import type { ReactNode } from 'react'
import { Image, ScrollView, View } from 'react-native'
import { AuthBrand } from './auth/AuthBrand'
import { AuthFrame } from './auth/AuthFrame'
import { BRAND_IMAGES, MASCOT_FIGURE, MASCOT_FIGURE_H } from './ui/brand'
import { HIDDEN } from './ui/hidden'
import { KeyboardAvoid } from './ui/KeyboardAvoid'
import { AppText } from './ui/Typography'

// The buddy waves from the top corner, whole, in the row beside the brand mark: his feet end above
// the title and his hand at the column's edge, so he is never cut off or under text.
const BUDDY_H = 92
const BUDDY_FEET_Y = 98
const BUDDY = BUDDY_H / MASCOT_FIGURE_H

function CornerBuddy() {
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: BUDDY_FEET_Y - BUDDY * MASCOT_FIGURE.bottom, right: -BUDDY * (1 - MASCOT_FIGURE.right), opacity: 0.8 }}
      {...HIDDEN}
    >
      <Image source={BRAND_IMAGES.mascotBuddy} style={{ width: BUDDY, height: BUDDY }} resizeMode="contain" />
    </View>
  )
}

// The phone sign-in layout, on native and on narrow web (AuthScaffold picks it): the brand mark
// with the buddy opposite, the title, one line under it and the form, in the same frame the
// welcome and onboarding screens use. iOS has no KeyboardAvoidingView: its 'padding' behaviour
// fights the ScrollView's own keyboard auto-scroll there and can bounce the tapped input out from
// under the touch, so the ScrollView insets itself through automaticallyAdjustKeyboardInsets. That
// prop does nothing on Android, where the edge-to-edge window does not resize, hence KeyboardAvoid
// (androidOnly).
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
          <CornerBuddy />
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
