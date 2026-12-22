import { Platform, StyleSheet } from 'react-native'
import { useEffect, type ReactNode } from 'react'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useMotion } from '../../lib/useMotion'
import { MASCOT_MOTION } from '../../theme/lyftrMotion'
import { ContentColumn } from '../ui/ContentColumn'
import { SafePage } from '../ui/SafePage'
import { Sky } from '../ui/Sky'

// The hero wash, still on the page it belongs to and fading out over the next one.
function Fading({ on, children }: { on: boolean; children: ReactNode }) {
  const { reduced } = useMotion()
  const opacity = useSharedValue(on && reduced ? 0 : 1)
  useEffect(() => {
    if (on && !reduced) opacity.value = withTiming(0, { duration: MASCOT_MOTION.washMs, easing: Easing.inOut(Easing.quad) })
  }, [on, reduced, opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>
}

// The page every signed-out screen is drawn on: safe area, the sky, and the narrow centred column (the
// main landmark on web). `hero` is for the screens the mascot stands in; the frame clips what his
// picture bleeds past the window.
export function AuthFrame({ children, hero = false, fromHero = false }: { children: ReactNode; hero?: boolean; /** Opened out of Welcome: its taller sky fades into this one. */ fromHero?: boolean }) {
  return (
    <SafePage className="overflow-hidden bg-surface-base">
      {hero ? null : <Sky />}
      {hero || fromHero ? <Fading on={fromHero}><Sky tall /></Fading> : null}
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        {children}
      </ContentColumn>
    </SafePage>
  )
}
