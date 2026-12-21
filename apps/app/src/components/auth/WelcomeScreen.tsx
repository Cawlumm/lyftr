import { useEffect, useRef } from 'react'
import { Animated, Image, Platform, View, useWindowDimensions } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { useMotion } from '../../lib/useMotion'
import { BRAND_IMAGES } from '../ui/brand'
import { Button } from '../ui/Button'
import { ArrowRight } from '../ui/icons'
import { linkProps } from '../ui/link'
import { AppText } from '../ui/Typography'
import { AuthBrand } from './AuthBrand'
import { AuthFrame } from './AuthFrame'

const HIDDEN =
  Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as const)
    : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const)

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

// The first screen a signed-out visitor sees: the name, the kettlebell buddy, one line of value
// and the two ways on. Sign-in and sign-up each have their own route.
export function WelcomeScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const open = (href: Href) => () => router.navigate(href)
  const { slow, reduced } = useMotion()
  const { width } = useWindowDimensions()
  const size = width < 360 ? 200 : 240
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current

  useEffect(() => {
    warm(BRAND_IMAGES.mascotBuddy, BRAND_IMAGES.wordmarkNavy, BRAND_IMAGES.wordmarkWhite)
  }, [])

  useEffect(() => {
    if (reduced) {
      enter.setValue(1)
      return
    }
    Animated.timing(enter, { toValue: 1, duration: slow, useNativeDriver: Platform.OS !== 'web' }).start()
  }, [reduced, slow, enter])

  const rise = { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }

  return (
    <AuthFrame>
      <View className="flex-1 justify-between pb-5 pt-8">
        <AuthBrand variant="wordmark" height={44} />
        <Animated.View style={[{ alignItems: 'center', gap: 24 }, rise]}>
          <View style={{ width: size, height: size }} {...HIDDEN}>
            <Image source={BRAND_IMAGES.mascotBuddy} style={{ width: size, height: size }} resizeMode="contain" />
          </View>
          <AppText variant="title" headingLevel={1} className="text-center text-[32px] leading-[34px]">{t('auth.welcome.value')}</AppText>
        </Animated.View>
        <View className="gap-3">
          <Button size="pill" title={t('auth.welcome.getStarted')} trailingIcon={ArrowRight} link={linkProps('/register', open('/register'))} />
          <Button variant="secondary" size="pill" title={t('auth.welcome.haveAccount')} link={linkProps('/login', open('/login'))} />
        </View>
      </View>
    </AuthFrame>
  )
}
