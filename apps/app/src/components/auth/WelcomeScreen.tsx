import { useEffect, useState } from 'react'
import { Image, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import Animated from 'react-native-reanimated'
import { useRouter, type Href } from 'expo-router'
import { demoMode, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { accountOffered, phoneOffered, useAuthStore, useServerInfo } from '../../lib/lyftr'
import { preloadHome, preloadSignIn } from '../../lib/preloadRoutes'
import { preloadPictures } from '../onboarding/preloadArt'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { AuthError } from '../authui'
import { BRAND_IMAGES, MASCOT_FIGURE, MASCOT_FIGURE_H, MASCOT_FIGURE_W } from '../ui/brand'
import { Button } from '../ui/Button'
import { HIDDEN } from '../ui/hidden'
import { ArrowRight } from '../ui/icons'
import { COMPACT_MAX_FONT_SCALE } from '../ui/interaction'
import { linkProps } from '../ui/link'
import { MASCOT_LIGHT, MASCOT_SHADOW } from '../ui/objects/hues'
import { AppText } from '../ui/Typography'
import { AuthBrand } from './AuthBrand'
import { AuthFrame } from './AuthFrame'
import { useMascotHome, useMascotStage } from './MascotStage'
import { useBuddyJump } from './useBuddyJump'
import { DemoButton } from './DemoButton'
import { AccountEntry } from './AccountEntry'
import { PhoneEntry } from './PhoneEntry'
import { useBloomReaction, useHeadlineReaction } from './entrance/reactions'
import { useEntrance, type Entrance } from './entrance/useEntrance'
import { SoftEllipse } from '../ui/SoftEllipse'

const WIDE = 768
const FIGURE_MAX_H = 380
const FIGURE_MAX_H_WIDE = 280
// Room under the feet for the shadow.
const SHADOW_ROOM = 16

// The buddy at his largest, with his shadow. He makes his entrance (entrance/), or where he cannot,
// jumps up from behind the words (`floor`, from the top of his picture, is where they start). He hops
// when tapped, and is the one who
// walks to the corner of the next screen (MascotStage). The hop is only for fun: it is no control, so
// neither the keyboard nor a screen reader stops at it.
function HeroBuddy({ size, floor, isDark, arrives, wide, entrance }: { size: number; floor: number; isDark: boolean; arrives: boolean; wide: boolean; entrance: Entrance }) {
  const { phase, clock, Show, start, leave } = entrance
  const home = useMascotHome('hero', 1, leave)
  const jump = useBuddyJump({ size, from: floor - size * MASCOT_FIGURE.mascotBuddy.top, arrives, wait: phase !== 'jump' })
  const playing = phase === 'play'
  const { stand } = jump
  // During his entrance the still picture and its shadow are there, unseen, for when it is over.
  useEffect(() => {
    if (phase === 'play' || phase === 'stand') stand()
  }, [phase, stand])
  const shadow = MASCOT_SHADOW[isDark ? 'dark' : 'light']
  const shadowW = size * MASCOT_FIGURE.mascotBuddy.feetWidth * 1.7
  const shadowH = shadowW * 0.16
  const feet = `${MASCOT_FIGURE.mascotBuddy.feetCenter * 100}% ${MASCOT_FIGURE.mascotBuddy.bottom * 100}%`
  return (
    <View ref={home.ref} collapsable={false} pointerEvents="box-none" style={{ width: size, height: size }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: size * MASCOT_FIGURE.mascotBuddy.feetCenter - shadowW / 2, top: size * MASCOT_FIGURE.mascotBuddy.bottom - shadowH * 0.6, width: shadowW, height: shadowH, opacity: playing ? 0 : 1 }}>
        <Animated.View style={[{ width: shadowW, height: shadowH }, jump.shadow]}>
          <SoftEllipse width={shadowW} height={shadowH} color={shadow.color} opacity={shadow.welcome} />
        </Animated.View>
      </View>
      {/* Open on every side but the bottom, where the ground hides him until he jumps. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: -size, top: -size, width: size * 3, height: size + floor, overflow: 'hidden', opacity: playing ? 0 : 1 }}>
        <Animated.View style={[{ position: 'absolute', left: size, top: size, width: size, height: size, transformOrigin: feet }, jump.body]}>
          <Animated.View style={home.style}>
            <Image testID="welcome-buddy-picture" source={BRAND_IMAGES.mascotBuddy} onLoad={jump.onLoad} fadeDuration={0} style={{ width: size, height: size }} resizeMode="contain" />
          </Animated.View>
        </Animated.View>
      </View>
      {Show ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, home.style]}>
          <Show size={size} isDark={isDark} clock={clock} fade={wide} onReady={start} />
        </Animated.View>
      ) : null}
      <View
        testID="welcome-buddy"
        style={{ position: 'absolute', left: size * MASCOT_FIGURE.mascotBuddy.left, top: size * MASCOT_FIGURE.mascotBuddy.top, width: size * MASCOT_FIGURE_W, height: size * MASCOT_FIGURE_H }}
        onStartShouldSetResponder={() => true}
        onResponderRelease={playing ? undefined : jump.hop}
      />
    </View>
  )
}

// The first screen a signed-out visitor sees: the name, the kettlebell buddy as the backdrop, one
// line of value and the two ways on. Sign-in and sign-up each have their own route.
export function WelcomeScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const open = (href: Href) => () => router.navigate(href)
  const { isDark } = useTheme()
  const { width } = useWindowDimensions()
  const [slot, setSlot] = useState<{ w: number; h: number } | null>(null)
  const login = useAuthStore((s) => s.login)
  // Someone coming back has no questions ahead.
  const phoneData = useAuthStore((s) => s.phoneData)
  const demo = demoMode(useServerInfo())
  const [demoError, setDemoError] = useState<UiMessage | null>(null)
  useEffect(() => {
    if (demo) preloadHome()
  }, [demo])
  const stage = useMascotStage()
  // He comes onto this screen only if it is the one on show and he is not already on another.
  const [arrives] = useState(() => !stage?.from())
  const { reduced } = useMotion()
  const [may] = useState(() => arrives && !reduced && (stage?.here() ?? 'hero') === 'hero')
  const entrance = useEntrance(may)
  const waiting = entrance.phase === 'wait'
  const headline = useHeadlineReaction(entrance.clock)
  const bloom = useBloomReaction(entrance.clock)
  useEffect(() => {
    void preloadPictures('welcome', [BRAND_IMAGES.mascotBuddy, BRAND_IMAGES.wordmarkNavy, BRAND_IMAGES.wordmarkWhite, BRAND_IMAGES.mascotKey])
  }, [])
  // After his own pictures: they are what is on screen.
  useEffect(() => {
    if (!waiting) preloadSignIn()
  }, [waiting])

  const onSlot = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout
    setSlot((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }))
  }

  // The figure takes the height the slot gives it, and never more than the window's width.
  const maxH = width >= WIDE ? FIGURE_MAX_H_WIDE : FIGURE_MAX_H
  const size = slot
    ? Math.floor(Math.min(maxH / MASCOT_FIGURE_H, (width - 16) / MASCOT_FIGURE_W, Math.max(0, slot.h - SHADOW_ROOM) / MASCOT_FIGURE_H))
    : 0
  const figureH = size * MASCOT_FIGURE_H
  const figureTop = slot ? Math.max(0, (slot.h - SHADOW_ROOM - figureH) / 2) : 0
  const pictureLeft = slot ? (slot.w - size * (MASCOT_FIGURE.mascotBuddy.left + MASCOT_FIGURE.mascotBuddy.right)) / 2 : 0
  const pictureTop = figureTop - size * MASCOT_FIGURE.mascotBuddy.top
  const glow = size * 1.4
  const light = MASCOT_LIGHT[isDark ? 'dark' : 'light']
  const fontSize = width < 340 ? 28 : width < 380 ? 32 : 36
  // One sentence a line. Copy without a full stop and a space just wraps.
  const lines = t(phoneOffered ? 'auth.welcome.phoneTitle' : 'auth.welcome.value').replace(/\.\s+/, '.\n')

  return (
    <AuthFrame hero>
      {/* It fills the screen, and scrolls only when large text needs more than the screen has: the picture
          gives up its room first. The margins let his light and his arms reach the window's edges. */}
      <ScrollView testID="welcome-scroll" className="-mx-5 flex-1" contentContainerClassName="px-5" contentContainerStyle={{ flexGrow: 1, overflow: 'hidden' }} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
        <View className="grow pb-5 pt-8">
          {/* Above the picture, whose glow reaches the top of a short screen. */}
          <View style={{ zIndex: 1 }}>
            <AuthBrand variant="wordmark" height={44} />
          </View>
          <View testID="welcome-slot" className="mt-2" style={{ flex: 1, minHeight: 0 }} onLayout={onSlot} pointerEvents="box-none" {...HIDDEN}>
            {slot && size > 0 ? (
              <>
                <SoftEllipse
                  width={glow}
                  height={glow}
                  color={light.color}
                  opacity={light.opacity}
                  style={{ left: (slot.w - glow) / 2, top: figureTop + (figureH - glow) / 2 }}
                />
                {entrance.phase === 'play' ? (
                  <Animated.View testID="welcome-bloom" pointerEvents="none" style={[{ position: 'absolute', left: (slot.w - glow) / 2, top: figureTop + (figureH - glow) / 2, width: glow, height: glow }, bloom]}>
                    <SoftEllipse width={glow} height={glow} color={light.color} opacity={light.opacity} />
                  </Animated.View>
                ) : null}
                <View pointerEvents="box-none" style={{ position: 'absolute', left: pictureLeft, top: pictureTop, width: size, height: size }}>
                  <HeroBuddy size={size} floor={slot.h - pictureTop} isDark={isDark} arrives={arrives} wide={width >= WIDE} entrance={entrance} />
                </View>
              </>
            ) : null}
          </View>
          {/* He shakes the words as he comes in; the buttons under them stay put. */}
          <Animated.View testID="welcome-headline" style={headline}>
            <View className="gap-1 pb-6">
              {/* Already as large as large text; past this its longest word breaks in the middle. */}
              <AppText variant="title" headingLevel={1} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} style={{ fontSize, lineHeight: Math.ceil(fontSize * 1.18), letterSpacing: -0.3 }}>{lines}</AppText>
              <AppText variant="body" color="secondary" className="mt-2 text-base">{t(!phoneOffered ? 'auth.welcome.subline' : phoneData ? (accountOffered ? 'account.keepLine' : 'auth.welcome.phoneBackLine') : 'auth.welcome.phoneLine')}</AppText>
            </View>
          </Animated.View>
          {accountOffered ? <AccountEntry /> : phoneOffered ? <PhoneEntry onServer={open('/login')} /> : (
            <View className="gap-1">
              <Button size="pill" title={t('auth.welcome.getStarted')} trailingIcon={ArrowRight} link={linkProps('/register', open('/register'))} />
              <Button variant="ghost" size="pill" title={t('auth.welcome.haveAccount')} link={linkProps('/login', open('/login'))} />
              {/* A demo server offers the way in here too, not only on the sign-in page; the phone app always does. */}
              {demo || Platform.OS !== 'web' ? <DemoButton size="pill" demoEnabled signIn={login} onFailed={setDemoError} /> : null}
              {demoError ? <AuthError message={uiMessage(demoError)} /> : null}
            </View>
          )}
        </View>
      </ScrollView>
    </AuthFrame>
  )
}
