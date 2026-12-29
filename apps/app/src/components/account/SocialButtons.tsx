import { useFonts } from 'expo-font'
import { Image, Pressable, Text, View } from 'react-native'
import { useTranslation, type ServerInfo, type SocialProvider } from '@lyftr/shared'
import { useHostedInfo } from '../../lib/hostedAccount'
import { askable } from '../../lib/socialSignIn'
import { useTheme } from '../../theme/useTheme'
import { AppText } from '../ui'
import { COMPACT_MAX_FONT_SCALE, PRESS } from '../ui/interaction'
import { AppleButton } from './AppleButton'

// As tall as the form's own button: neither provider may be smaller than another way in.
const HEIGHT = 56

/** The providers that can be asked here: this build knows how, and the hosted service takes them. These
 *  pages only ever speak to the hosted service. No other server may be given such a token. */
export const providersOf = (info: ServerInfo | null): SocialProvider[] => askable.filter((p) => info?.social?.includes(p))
export const useProviders = () => providersOf(useHostedInfo())

// Google's rules for a button of one's own (developers.google.com/identity/branding-guidelines): its
// colours, its font, its logo, and the measures of its 44 pt picture made larger as a whole.
const GOOGLE = {
  light: { fill: '#FFFFFF', line: '#747775', ink: '#1F1F1F' },
  dark: { fill: '#131314', line: '#8E918F', ink: '#E3E3E3' },
}
const SCALE = HEIGHT / 44
const LOGO = 20 * SCALE

function GoogleButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  // Only the letters of these words are in the file. A text measured before the font came would be cut.
  const [there] = useFonts({ GoogleSansMedium: require('../../../assets/google/GoogleSans-Medium.ttf') })
  const look = GOOGLE[isDark ? 'dark' : 'light']
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`flex-row items-center justify-center rounded-full border ${PRESS.control}`}
      style={{ minHeight: HEIGHT, paddingHorizontal: 16 * SCALE, gap: 12 * SCALE, backgroundColor: look.fill, borderColor: look.line }}
    >
      <Image source={require('../../../assets/google/google.png')} style={{ width: LOGO, height: LOGO }} />
      <Text key={String(there)} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} style={{ fontFamily: there ? 'GoogleSansMedium' : undefined, fontSize: 14 * SCALE, lineHeight: 20 * SCALE, color: look.ink }}>
        {t('account.social.google')}
      </Text>
    </Pressable>
  )
}

export function ProviderButton({ provider, onPress }: { provider: SocialProvider; onPress: () => void }) {
  return provider === 'apple' ? <AppleButton height={HEIGHT} onPress={onPress} /> : <GoogleButton onPress={onPress} />
}

/** Every provider there is, and the line between them and the email above. Nothing where there is none. */
export function SocialButtons({ onPress, busy }: { onPress: (provider: SocialProvider) => void; busy: boolean }) {
  const { t } = useTranslation()
  const providers = useProviders()
  if (!providers.length) return null
  return (
    <View className="gap-3" pointerEvents={busy ? 'none' : 'auto'} style={busy ? { opacity: 0.5 } : undefined}>
      <View className="mb-1 flex-row items-center gap-3">
        <View className="h-px flex-1 bg-surface-border" />
        <AppText variant="caption" color="secondary">{t('account.social.or')}</AppText>
        <View className="h-px flex-1 bg-surface-border" />
      </View>
      {providers.map((p) => <ProviderButton key={p} provider={p} onPress={() => onPress(p)} />)}
    </View>
  )
}
