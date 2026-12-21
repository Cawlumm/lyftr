import { Platform, View } from 'react-native'
import { useEffect, type ReactNode } from 'react'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useMotion } from '../../lib/useMotion'
import { MASCOT_MOTION } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { ContentColumn } from '../ui/ContentColumn'
import { HUES } from '../ui/objects/hues'

// The welcome screen's deeper wash, taller and in three steps.
const HERO_WASH = { light: ['#A9D8F7', '#D6ECFB'], dark: ['#14305A', '#112448'] } as const

// The hero wash, still on the page it belongs to and fading out over the next one.
function Fading({ on, children }: { on: boolean; children: ReactNode }) {
  const { reduced } = useMotion()
  const opacity = useSharedValue(on && reduced ? 0 : 1)
  useEffect(() => {
    if (on && !reduced) opacity.value = withTiming(0, { duration: MASCOT_MOTION.washMs, easing: Easing.inOut(Easing.quad) })
  }, [on, reduced, opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: '75%' }, style]}>{children}</Animated.View>
}

// The page every signed-out screen is drawn on: safe area, the sky wash fading into the base
// over the top of the window, and the narrow centred column (the main landmark on web). The
// wash is absolute and out of layout, so it never moves the content.
// `hero` is the welcome screen's wash; the frame clips what its picture bleeds past the window.
export function AuthFrame({ children, wash = true, hero = false, fromHero = false }: { children: ReactNode; wash?: boolean; hero?: boolean; /** Opened out of Welcome: its wash fades into this one. */ fromHero?: boolean }) {
  const { isDark, colors } = useTheme()
  const top = HUES.sky[isDark ? 'dark' : 'light'].wash
  const [a, b] = HERO_WASH[isDark ? 'dark' : 'light']
  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']} style={{ overflow: 'hidden' }}>
      {wash && !hero ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '45%' }}>
          <LinearGradient colors={[top, colors.base]} style={{ flex: 1 }} />
        </View>
      ) : null}
      {(wash && hero) || fromHero ? (
        <Fading on={fromHero}>
          <LinearGradient colors={[a, b, colors.base]} locations={[0, 0.55, 1]} style={{ flex: 1 }} />
        </Fading>
      ) : null}
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        {children}
      </ContentColumn>
    </SafeAreaView>
  )
}
