import { useEffect, useRef, useState } from 'react'
import { Animated, Image, Platform, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { BRAND_IMAGES, MASCOT_FIGURE, MASCOT_FIGURE_H, MASCOT_FIGURE_W } from '../ui/brand'
import { Button } from '../ui/Button'
import { HIDDEN } from '../ui/hidden'
import { ArrowRight } from '../ui/icons'
import { linkProps } from '../ui/link'
import { AppText } from '../ui/Typography'
import { AuthBrand } from './AuthBrand'
import { AuthFrame } from './AuthFrame'
import { SoftEllipse } from './SoftEllipse'

function warm(...sources: Parameters<typeof Image.resolveAssetSource>[0][]) {
  for (const source of sources) {
    try {
      const uri = Image.resolveAssetSource(source)?.uri
      if (uri) void Image.prefetch(uri).catch(() => undefined)
    } catch {
      // A picture that fails to warm just loads when it is drawn.
    }
  }
}

const WIDE = 768
const FIGURE_MAX_H = 380
const FIGURE_MAX_H_WIDE = 280
// Room under the feet for the shadow.
const SHADOW_ROOM = 16

// The first screen a signed-out visitor sees: the name, the kettlebell buddy as the backdrop, one
// line of value and the two ways on. Sign-in and sign-up each have their own route.
export function WelcomeScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const open = (href: Href) => () => router.navigate(href)
  const { slow, reduced } = useMotion()
  const { isDark } = useTheme()
  const { width } = useWindowDimensions()
  const [slot, setSlot] = useState<{ w: number; h: number } | null>(null)
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current

  useEffect(() => {
    warm(BRAND_IMAGES.mascotBuddy, BRAND_IMAGES.wordmarkNavy, BRAND_IMAGES.wordmarkWhite)
  }, [])

  useEffect(() => {
    if (reduced) {
      enter.setValue(1)
      return
    }
    const run = Animated.timing(enter, { toValue: 1, duration: slow, useNativeDriver: Platform.OS !== 'web' })
    run.start()
    return () => run.stop()
  }, [reduced, slow, enter])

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
  const pictureLeft = slot ? (slot.w - size * (MASCOT_FIGURE.left + MASCOT_FIGURE.right)) / 2 : 0
  const pictureTop = figureTop - size * MASCOT_FIGURE.top
  const glow = size * 1.4
  const shadowW = size * MASCOT_FIGURE.feetWidth * 1.7
  const shadowH = shadowW * 0.16
  const rise = { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }
  const fontSize = width < 340 ? 28 : width < 380 ? 32 : 36
  // One sentence a line. Copy without a full stop and a space just wraps.
  const lines = t('auth.welcome.value').replace(/\.\s+/, '.\n')

  return (
    <AuthFrame hero>
      <View className="flex-1 pb-5 pt-8">
        {/* Above the picture, whose glow reaches the top of a short screen. */}
        <View style={{ zIndex: 1 }}>
          <AuthBrand variant="wordmark" height={44} />
        </View>
        <View className="mt-2" style={{ flex: 1, minHeight: 0 }} onLayout={onSlot} pointerEvents="none" {...HIDDEN}>
          {slot && size > 0 ? (
            <>
              <SoftEllipse
                width={glow}
                height={glow}
                color={isDark ? '#22B8CF' : '#FFFFFF'}
                opacity={isDark ? 0.2 : 0.6}
                style={{ left: (slot.w - glow) / 2, top: figureTop + (figureH - glow) / 2 }}
              />
              <Animated.View style={[{ position: 'absolute', left: pictureLeft, top: pictureTop, width: size, height: size }, rise]}>
                <SoftEllipse
                  width={shadowW}
                  height={shadowH}
                  color={isDark ? '#000000' : '#143C6E'}
                  opacity={isDark ? 0.55 : 0.3}
                  style={{ left: size * MASCOT_FIGURE.feetCenter - shadowW / 2, top: size * MASCOT_FIGURE.bottom - shadowH * 0.6 }}
                />
                <Image source={BRAND_IMAGES.mascotBuddy} style={{ width: size, height: size }} resizeMode="contain" />
              </Animated.View>
            </>
          ) : null}
        </View>
        <View className="gap-1 pb-6">
          <AppText variant="title" headingLevel={1} style={{ fontSize, lineHeight: fontSize + 4, letterSpacing: -0.3 }}>{lines}</AppText>
          <AppText variant="body" color="secondary" className="mt-2 text-base">{t('auth.welcome.subline')}</AppText>
        </View>
        <View className="gap-1">
          <Button size="pill" title={t('auth.welcome.getStarted')} trailingIcon={ArrowRight} link={linkProps('/register', open('/register'))} />
          <Button variant="ghost" size="pill" title={t('auth.welcome.haveAccount')} link={linkProps('/login', open('/login'))} />
        </View>
      </View>
    </AuthFrame>
  )
}
