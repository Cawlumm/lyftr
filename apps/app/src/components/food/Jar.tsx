import { Image, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { useTheme } from '../../theme/useTheme'
import { whole } from './words'

// A day's average of one macro in a jar that fills to the day's target.
const FILL = {
  protein: require('../../../assets/food/jar-teal.webp'),
  carbs: require('../../../assets/food/jar-blue.webp'),
  fat: require('../../../assets/food/jar-cream.webp'),
}
const PALE = { light: require('../../../assets/food/jar-pale.webp'), dark: require('../../../assets/food/jar-night.webp') }
const W = 92
const H = 112
const INK = '#0B1B33'

export function Jar({ macro, value, target }: { macro: keyof typeof FILL; value: number; target?: number }) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const height = H * 0.82 * Math.min(1, target ? value / target : 0)
  // The number stands on the colour once that has risen behind it, on the empty jar before.
  const ink = height < 56 ? colors.txPrimary : macro === 'carbs' ? '#FFFFFF' : INK
  const name = t(`food.macro.${macro}`)
  // Without a target there is no "of", and the jar stays unfilled.
  const of = target === undefined ? '' : t('food.over.of', { target: whole(target) })
  return (
    <View accessible accessibilityLabel={[name, `${whole(value)} g`, of].filter(Boolean).join(', ')} className="min-w-0 flex-1 items-center">
      <View style={{ width: W, height: H }}>
        <Image source={PALE[isDark ? 'dark' : 'light']} alt="" style={{ position: 'absolute', width: W, height: H }} />
        <View style={{ position: 'absolute', bottom: 0, width: W, height, overflow: 'hidden' }}>
          <Image source={FILL[macro]} alt="" style={{ position: 'absolute', bottom: 0, width: W, height: H }} />
        </View>
        <AppText variant="heading" role={undefined} allowFontScaling={false} className="absolute left-0 right-0 text-center text-[27px] leading-[30px]" style={{ top: 48, color: ink }}>{whole(value)}</AppText>
      </View>
      <AppText variant="subheading" maxFontSizeMultiplier={1.4} className="mt-1 text-center">{name}</AppText>
      {of ? <AppText variant="caption" maxFontSizeMultiplier={1.4} className="text-center">{of}</AppText> : null}
    </View>
  )
}
