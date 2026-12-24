import { Image, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTranslation } from '@lyftr/shared'
import { BAR, LOAD } from '../progress/liftArt'
import { AppText } from '../ui/Typography'
import { Sky } from '../ui/Sky'
import { useTheme } from '../../theme/useTheme'

const WIDE = 250
const Z = 0.62
const PLATE = LOAD[45]

// While the app opens, and while a page is on its way: the loaded bar on the sky. Still, as the picture it is.
export function LaunchScreen() {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const w = PLATE.w * Z
  const h = (PLATE.d + 4) * Z
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')} className="flex-1 items-center justify-center gap-6 bg-surface-base">
      <Sky />
      <View style={{ width: WIDE, height: h, justifyContent: 'center' }}>
        <LinearGradient colors={BAR[isDark ? 'dark' : 'light']} style={{ height: 6, borderRadius: 3 }} />
        {([1, -1] as const).map((side) => (
          <Image key={side} source={PLATE.image} resizeMode="stretch" style={{ position: 'absolute', width: w, height: h, left: WIDE / 2 + side * 52 - w / 2, transform: [{ scaleX: side }] }} />
        ))}
      </View>
      <AppText variant="title" aria-hidden accessibilityElementsHidden importantForAccessibility="no">lyftr</AppText>
    </View>
  )
}
