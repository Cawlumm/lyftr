import { useState, type ReactNode } from 'react'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Image, ScrollView, useWindowDimensions, View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { MASCOT_MOTION, STEP_MOTION } from '../theme/lyftrMotion'
import { AuthFrame } from './auth/AuthFrame'
import { useMascotHome, useMascotStage } from './auth/MascotStage'
import { Arrive, LayerContext, type Layer } from './ui/Arrive'
import { BRAND_IMAGES, MASCOT_FIGURE, MASCOT_FIGURE_H } from './ui/brand'
import { scrollBleed } from './ui/ContentColumn'
import { HIDDEN } from './ui/hidden'
import { IconButton } from './ui/IconButton'
import { ArrowLeft } from './ui/icons'
import { KeyboardAvoid } from './ui/KeyboardAvoid'
import { AppText } from './ui/Typography'

// The buddy holds a key up in the top corner, whole, in the row beside the brand mark: his feet end
// above the title and his hand at the column's edge, so he is never cut off or under text.
const BUDDY_H = 92
const BUDDY_FEET_Y = 98
const BUDDY = BUDDY_H / MASCOT_FIGURE_H
// He lands waving and then holds up the key. The two pictures stand on the same feet, and the key's
// right edge is the one that stops at the column.
const WAVE = MASCOT_FIGURE.mascotBuddy
const KEY = MASCOT_FIGURE.mascotKey
const KEY_LEFT = BUDDY * (WAVE.feetCenter - KEY.feetCenter)
const KEY_TOP = BUDDY * (WAVE.bottom - KEY.bottom)
const RIGHT = -(BUDDY - KEY_LEFT - BUDDY * KEY.right)

function CornerBuddy() {
  const home = useMascotHome('corner', 0.8)
  const { landed } = home
  const wave = useAnimatedStyle(() => ({ opacity: 1 - landed.value }))
  const key = useAnimatedStyle(() => ({ opacity: landed.value }))
  return (
    <View
      ref={home.ref}
      collapsable={false}
      pointerEvents="none"
      style={{ position: 'absolute', top: BUDDY_FEET_Y - BUDDY * WAVE.bottom, right: RIGHT, width: BUDDY, height: BUDDY }}
      {...HIDDEN}
    >
      <Animated.View style={home.style}>
        <Animated.View style={wave}>
          <Image source={BRAND_IMAGES.mascotBuddy} style={{ width: BUDDY, height: BUDDY }} resizeMode="contain" />
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', left: KEY_LEFT, top: KEY_TOP }, key]}>
          <Image testID="corner-key" source={BRAND_IMAGES.mascotKey} fadeDuration={0} style={{ width: BUDDY, height: BUDDY }} resizeMode="contain" />
        </Animated.View>
      </Animated.View>
    </View>
  )
}

// The form comes in while he crosses from Welcome. Between sign-in and sign-up he stays put and the
// words change quietly; the first screen opened is simply there.
const FROM: Record<'hero' | 'corner', Layer> = {
  hero: { leaving: false, dir: 1, quiet: false, arrives: true, delay: MASCOT_MOTION.formDelay, keepsChrome: true },
  corner: { leaving: false, dir: 1, quiet: true, arrives: true, delay: -STEP_MOTION.quiet.delay, keepsChrome: true },
}

// The sign-in layout at every width, one narrow column: back, the title with the buddy opposite, one line under it and the form, in the same frame the
// welcome and onboarding screens use. iOS has no KeyboardAvoidingView: its 'padding' behaviour
// fights the ScrollView's own keyboard auto-scroll there and can bounce the tapped input out from
// under the touch, so the ScrollView insets itself through automaticallyAdjustKeyboardInsets. That
// prop does nothing on Android, where the edge-to-edge window does not resize, hence KeyboardAvoid
// (androidOnly).
export function AuthStack({ heading, subtitle, onBack, children }: { heading: string; subtitle: string; /** Where Back is not the page before. */ onBack?: () => void; children: ReactNode }) {
  const { t } = useTranslation()
  const stage = useMascotStage()
  // Beside the buddy a phone this narrow has no room for a long word at full size: "Contraseña" broke in two.
  const narrow = useWindowDimensions().width < 360
  const [from] = useState(() => stage?.from() ?? null)
  return (
    <LayerContext.Provider value={from ? FROM[from] : null}>
      <AuthFrame fromHero={from === 'hero'}>
        <KeyboardAvoid androidOnly>
          <ScrollView
            style={scrollBleed}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
          >
            <CornerBuddy />
            <View className="gap-2 pt-8">
              <View className="-ml-2 self-start">
                <IconButton
                  icon={ArrowLeft}
                  label={t('common.goBack')}
                  variant="ghost"
                  size="md"
                  onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.navigate('/welcome')))}
                />
              </View>
              <Arrive at={0}>
                {/* Room for the buddy beside the title. */}
                <View className="mt-4 gap-2 pr-[104px]">
                  <AppText variant="title" headingLevel={1} className={narrow ? 'text-[30px] leading-[36px]' : 'text-[36px] leading-[43px]'}>{heading}</AppText>
                  <AppText variant="body" color="secondary">{subtitle}</AppText>
                </View>
              </Arrive>
            </View>
            <Arrive at={1}>{children}</Arrive>
          </ScrollView>
        </KeyboardAvoid>
      </AuthFrame>
    </LayerContext.Provider>
  )
}
