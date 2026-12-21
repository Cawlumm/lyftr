import type { ReactNode } from 'react'
import { Image, ScrollView, Text, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AuthStack } from './AuthStack'
import { BRAND_IMAGES } from './ui/brand'
import { Icon } from './ui/Icon'
import { Apple, Dumbbell, TrendingUp, type LucideIcon } from './ui/icons'
import { useBreakpoint } from '../lib/useBreakpoint'
import { useTheme } from '../theme/useTheme'

const PANEL = '#1B2A4A'

const FEATURES: { icon: LucideIcon; label: 'auth.hero.features.workouts' | 'auth.hero.features.food' | 'auth.hero.features.progress' }[] = [
  { icon: Dumbbell, label: 'auth.hero.features.workouts' },
  { icon: Apple, label: 'auth.hero.features.food' },
  { icon: TrendingUp, label: 'auth.hero.features.progress' },
]

// From lg the sign-in screens are a split like the Vite pages: a brand panel on the left and the
// form centred on the right. The panel is navy in both themes, so white text on it measures well
// above AA. Below lg it is the phone layout.
export function AuthScaffold(props: { heading: string; subtitle: string; children: ReactNode }) {
  const { lg } = useBreakpoint()
  return lg ? <AuthSplit {...props} /> : <AuthStack {...props} />
}

function AuthSplit({ heading, subtitle, children }: { heading: string; subtitle: string; children: ReactNode }) {
  const { t } = useTranslation()
  const { colors } = useTheme()

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.base }}>
      <View role="complementary" aria-label={t('auth.tagline')} style={{ flex: 1, overflow: 'hidden' }}>
        <View style={{ flex: 1, padding: 48, backgroundColor: PANEL }}>
          <Image source={BRAND_IMAGES.wordmarkWhite} style={{ width: 106, height: 48 }} resizeMode="contain" accessibilityLabel={t('auth.welcome.logoLabel')} />

          <View style={{ flex: 1, justifyContent: 'center', gap: 28, maxWidth: 440, paddingVertical: 48 }}>
            <View>
              <Text style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 48, lineHeight: 52, letterSpacing: -1, color: '#fff' }}>
                {t('auth.hero.headline')}
              </Text>
              <Text style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 48, lineHeight: 52, letterSpacing: -1, color: '#22d3ee' }}>
                {t('auth.hero.headlineAccent')}
              </Text>
            </View>
            <Text style={{ fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 16, lineHeight: 25, color: 'rgba(255,255,255,0.78)' }}>
              {t('auth.hero.description')}
            </Text>
            <View role="list" style={{ gap: 14 }}>
              {FEATURES.map(({ icon, label }) => (
                <View key={label} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,184,217,0.14)' }}>
                    <Icon icon={icon} size="md" color="#22d3ee" />
                  </View>
                  <Text style={{ fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 15, color: 'rgba(255,255,255,0.86)' }}>{t(label)}</Text>
                </View>
              ))}
            </View>
          </View>

          <View pointerEvents="none" style={{ position: 'absolute', right: 32, bottom: 24, width: 220, height: 220 }} aria-hidden>
            <Image source={BRAND_IMAGES.mascotBuddyLift} style={{ width: 220, height: 220 }} resizeMode="contain" />
          </View>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 48, paddingVertical: 56 }}
        keyboardShouldPersistTaps="handled"
      >
        <View role="main" style={{ width: '100%', maxWidth: 400 }}>
          <Text
            role="heading"
            aria-level={1}
            style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 34, lineHeight: 38, letterSpacing: -0.7, color: colors.txPrimary }}
          >
            {heading}
          </Text>
          <Text style={{ fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 15, color: colors.txSecondary, marginTop: 8, marginBottom: 8 }}>
            {subtitle}
          </Text>
          {children}
        </View>
      </ScrollView>
    </View>
  )
}
