import { Platform, View } from 'react-native'
import type { ReactNode } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from '../../theme/useTheme'
import { ContentColumn } from '../ui/ContentColumn'
import { HUES } from '../ui/objects/hues'

// The page every signed-out screen is drawn on: safe area, the sky wash fading into the base
// over the top of the window, and the narrow centred column (the main landmark on web). The
// wash is absolute and out of layout, so it never moves the content.
export function AuthFrame({ children, wash = true }: { children: ReactNode; wash?: boolean }) {
  const { isDark, colors } = useTheme()
  const top = HUES.sky[isDark ? 'dark' : 'light'].wash
  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']}>
      {wash ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '45%' }}>
          <LinearGradient colors={[top, colors.base]} style={{ flex: 1 }} />
        </View>
      ) : null}
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        {children}
      </ContentColumn>
    </SafeAreaView>
  )
}
