import { Platform, View } from 'react-native'
import type { ReactNode } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from '../../theme/useTheme'
import { ContentColumn } from '../ui/ContentColumn'
import { HUES } from '../ui/objects/hues'

// The welcome screen's deeper wash, taller and in three steps.
const HERO_WASH = { light: ['#A9D8F7', '#D6ECFB'], dark: ['#14305A', '#112448'] } as const

// The page every signed-out screen is drawn on: safe area, the sky wash fading into the base
// over the top of the window, and the narrow centred column (the main landmark on web). The
// wash is absolute and out of layout, so it never moves the content.
// `hero` is the welcome screen's wash; the frame clips what its picture bleeds past the window.
export function AuthFrame({ children, wash = true, hero = false }: { children: ReactNode; wash?: boolean; hero?: boolean }) {
  const { isDark, colors } = useTheme()
  const top = HUES.sky[isDark ? 'dark' : 'light'].wash
  const [a, b] = HERO_WASH[isDark ? 'dark' : 'light']
  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']} style={{ overflow: 'hidden' }}>
      {wash ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: hero ? '75%' : '45%' }}>
          <LinearGradient
            colors={hero ? [a, b, colors.base] : [top, colors.base]}
            locations={hero ? [0, 0.55, 1] : undefined}
            style={{ flex: 1 }}
          />
        </View>
      ) : null}
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        {children}
      </ContentColumn>
    </SafeAreaView>
  )
}
