import { Image, View } from 'react-native'
import { useTheme } from '../../theme/useTheme'

// The day's bowl: the colour goes up to what was eaten, a full bowl is the target, more lies on top.
const FULL = require('../../../assets/food/th-bowl-full.webp')
const HEAP = require('../../../assets/food/th-heap.webp')
// The near side of the bowl, over what is in it.
const FRONT = require('../../../assets/food/th-bowl-front.webp')
const PALE = { light: require('../../../assets/food/th-bowl-pale.webp'), dark: require('../../../assets/food/th-bowl-night.webp') }

/** How far under the top of the bowl's box its rim is; the box leaves room for what lies on top. */
export const rimOf = (width: number) => heightOf(width) * 0.2
const heightOf = (width: number) => (width * 172) / 288

export function DayBowl({ eaten, target, width, line }: {
  eaten: number
  target: number
  width: number
  /** A line stands at the rim: what is over the target rises past it. */
  line?: boolean
}) {
  const { isDark } = useTheme()
  const height = heightOf(width)
  const share = target > 0 ? eaten / target : 0
  const filled = Math.min(1, Math.max(0, share))
  const over = Math.min(1, Math.max(0, share - 1) / 0.25)
  return (
    <View testID="day-bowl" style={{ width, height: height * 1.2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Image source={PALE[isDark ? 'dark' : 'light']} alt="" style={{ position: 'absolute', bottom: 0, width, height }} />
      <View style={{ position: 'absolute', bottom: 0, width, height: height * filled, overflow: 'hidden' }}>
        {eaten > 0 ? <Image source={FULL} alt="" style={{ position: 'absolute', bottom: 0, width, height }} /> : null}
      </View>
      {share > 1.02 ? (
        <>
          <Image source={HEAP} alt="" style={{ position: 'absolute', left: width * 0.1, bottom: height * (line ? 0.66 + over * 0.12 : 0.5 + over * 0.1), width: width * 0.8, height: (width * 0.8 * 94) / 252 }} />
          <Image source={FRONT} alt="" style={{ position: 'absolute', bottom: 0, width, height }} />
        </>
      ) : null}
    </View>
  )
}
