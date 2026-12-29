import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, Text, useWindowDimensions, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { usePathname } from 'expo-router'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { useTranslation } from '@lyftr/shared'
import { Icon, interactive, isPlainClick, type Click } from '../ui'
import { useKeyboardUp } from '../ui/KeyboardAvoid'
import { useWorkoutSession } from '../../lib/lyftr'
import { useFinished } from '../../lib/finished'
import { useNavTabs } from '../../lib/navTabs'
import { haptic } from '../../lib/haptics'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useMotion } from '../../lib/useMotion'
import { TAB_MOTION } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { BAR, barBottom } from './barLayout'
import { LiveWorkout } from './LiveWorkout'
import { useTabPress } from './useTabPress'

// RN's types have neither prop; react-native-web renders an <a href> with aria-current.
const linkTo = (href: string, current: boolean) =>
  (Platform.OS === 'web' ? { accessibilityRole: 'link', href, 'aria-current': current ? 'page' : undefined } : { accessibilityRole: 'tab', accessibilityState: { selected: current } }) as object

/** Where the bar is: beside the page (wide web), floating over it, or away: behind the keyboard, and
 *  under a running workout, which takes the whole screen (its arrow and Android's back are the way
 *  out). */
export function useBarPlacement() {
  const { lg } = useBreakpoint()
  const { bottom } = useSafeAreaInsets()
  const { fontScale } = useWindowDimensions()
  const pathname = usePathname()
  const keyboardUp = useKeyboardUp()
  // Until the finish page is over it, too: the bar must not show between the two.
  const running = useWorkoutSession((s) => s.session !== null)
  const finished = useFinished((s) => s.finish !== null)
  const workout = pathname === '/workouts/active' && (running || finished)
  const mode = Platform.OS === 'web' && lg ? 'side' : keyboardUp || workout ? 'hidden' : 'floating'
  const height = fontScale > 1.3 ? BAR.largeHeight : BAR.height
  const gap = barBottom(bottom)
  return { mode, height, gap, inset: mode === 'floating' ? height + gap + BAR.gap : 0 } as const
}

// The bar on phones: a capsule over the page, the button of the page on screen marked, and the
// running workout as a plate beside it, so it takes no height of its own.
export function TabBar(props: BottomTabBarProps & { placement: ReturnType<typeof useBarPlacement> }) {
  const { placement } = props
  const tabs = useNavTabs()
  const { t } = useTranslation()
  const { colors, isDark } = useTheme()
  const { reduced } = useMotion()
  const keyboardUp = useKeyboardUp()
  const { lit, press } = useTabPress(props)
  const at = tabs.findIndex((tab) => tab.key === lit)
  const [width, setWidth] = useState(0)
  const slot = width / tabs.length
  const x = useSharedValue(0)
  const [placed, setPlaced] = useState(false)
  // Under the finish page nobody sees it, and leaving that page is no press of a button.
  const finished = useFinished((s) => s.finish !== null)
  const covered = useRef(finished)
  useEffect(() => {
    if (!slot || at < 0) return
    const unseen = finished || covered.current
    covered.current = finished
    // The first placing, and every one under Reduce Motion, is where it ends.
    x.value = placed && !reduced && !unseen ? withSpring(at * slot, TAB_MOTION.marker) : at * slot
    if (!placed) setPlaced(true)
  }, [at, slot, reduced, placed, x, finished])
  const marker = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))

  // Behind the keyboard it is only put out of sight: taken down, the plate's picture would load again
  // as it comes back, and blink.
  const away = placement.mode === 'hidden'
  if (away && !keyboardUp) return null

  return (
    <View
      testID="tab-bar"
      pointerEvents={away ? 'none' : 'box-none'}
      aria-hidden={away}
      accessibilityElementsHidden={away}
      importantForAccessibility={away ? 'no-hide-descendants' : 'auto'}
      style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: BAR.side, paddingBottom: placement.gap, opacity: away ? 0 : 1 }}
    >
      <View pointerEvents="box-none" className="w-full max-w-md flex-row items-center self-center" style={{ gap: BAR.gap }}>
        <View
          role="navigation"
          aria-label={t('nav.primary')}
          className="min-w-0 flex-1 rounded-full border border-surface-border bg-surface-raised"
          style={{ height: placement.height, padding: 4, boxShadow: isDark ? '0 12px 28px -12px rgba(0,0,0,0.55)' : '0 12px 28px -12px rgba(20,60,110,0.3)' }}
        >
          <View role={Platform.OS === 'web' ? undefined : 'tablist'} className="flex-1 flex-row" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {placed && at >= 0 ? (
              <Animated.View pointerEvents="none" testID="tab-marker" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: slot }, marker]}>
                <View className="flex-1 rounded-full bg-surface-muted" />
              </Animated.View>
            ) : null}
            {tabs.map((tab, i) => {
              const on = i === at
              return (
                <Pressable
                  key={tab.key}
                  {...linkTo(tab.href, on)}
                  onPress={(e: Click) => {
                    if (!isPlainClick(e)) return
                    e?.preventDefault?.()
                    haptic.select()
                    press(tab)
                  }}
                  className={`min-h-[44px] min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full active:opacity-70 ${interactive(on ? '' : 'hover:bg-surface-muted/60', { inset: true })}`}
                >
                  <Icon icon={tab.icon} size={22} color={on ? colors.txPrimary : colors.txSecondary} strokeWidth={on ? 2.4 : 1.9} />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1.25}
                    className={`text-[12px] leading-[15px] ${on ? 'font-sans-bold text-tx-primary' : 'font-sans-semibold text-tx-secondary'}`}
                  >
                    {t(tab.label)}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
        {/* Home says it on its main button already. */}
        {lit === 'home' ? null : <LiveWorkout as="plate" />}
      </View>
    </View>
  )
}
