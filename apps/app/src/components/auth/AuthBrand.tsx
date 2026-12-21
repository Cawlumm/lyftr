import { Image, Platform, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { BRAND_IMAGES } from '../ui/brand'

const MARK = 48
// The wordmark files are 218x96.
const WORDMARK_RATIO = 218 / 96

const HIDDEN =
  Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as const)
    : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const)

// The brand at the head of a signed-out screen. Both pictures have a fixed width and height so
// the page does not shift as they load. The mark is decoration beside a heading; the wordmark
// stands alone, so it carries the name.
export function AuthBrand({ variant = 'mark', height = 44 }: { variant?: 'mark' | 'wordmark'; height?: number }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  if (variant === 'mark') {
    return (
      <View style={{ width: MARK, height: MARK }} {...HIDDEN}>
        <Image source={BRAND_IMAGES.logoMark} style={{ width: MARK, height: MARK, borderRadius: 12 }} resizeMode="contain" />
      </View>
    )
  }
  return (
    <Image
      source={isDark ? BRAND_IMAGES.wordmarkWhite : BRAND_IMAGES.wordmarkNavy}
      style={{ width: Math.round(height * WORDMARK_RATIO), height }}
      resizeMode="contain"
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('auth.welcome.logoLabel')}
    />
  )
}
