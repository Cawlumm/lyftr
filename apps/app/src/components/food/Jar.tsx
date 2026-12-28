import { Image, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { useTheme } from '../../theme/useTheme'
import { grams, whole } from './words'

// One macro of a day, or a day's average, in a jar that fills to the day's target. With no target
// there is nothing to fill: the grams and the name, plain.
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
  if (target === undefined) {
    return (
      <View accessible accessibilityLabel={`${name}, ${whole(value)} g`} className="min-w-0 flex-1 items-center">
        <AppText variant="heading" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>{grams(value)}</AppText>
        <AppText variant="subheading" maxFontSizeMultiplier={1.4} className="mt-1 text-center">{name}</AppText>
      </View>
    )
  }
  const of = t('food.over.of', { target: whole(target) })
  return (
    <View accessible accessibilityLabel={[name, `${whole(value)} g`, of].join(', ')} className="min-w-0 flex-1 items-center">
      <View style={{ width: W, height: H }}>
        <Image source={PALE[isDark ? 'dark' : 'light']} alt="" style={{ position: 'absolute', width: W, height: H }} />
        <View style={{ position: 'absolute', bottom: 0, width: W, height, overflow: 'hidden' }}>
          <Image source={FILL[macro]} alt="" style={{ position: 'absolute', bottom: 0, width: W, height: H }} />
        </View>
        <AppText variant="heading" role={undefined} allowFontScaling={false} className="absolute left-0 right-0 text-center text-[27px] leading-[30px]" style={{ top: 48, color: ink }}>{whole(value)}</AppText>
      </View>
      <AppText variant="subheading" maxFontSizeMultiplier={1.4} className="mt-1 text-center">{name}</AppText>
      <AppText variant="caption" maxFontSizeMultiplier={1.4} className="text-center">{of}</AppText>
    </View>
  )
}
