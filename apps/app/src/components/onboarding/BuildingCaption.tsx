import { useEffect, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { EASING } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { AppText } from '../ui/Typography'

const LINE = 26
const SLIDE_PX = 4

// The words under the bar: one text area of a fixed two lines, so nothing below it moves. A new
// caption fades in with a 4 px slide while the last one fades out; under reduced motion it is
// the fade alone. The one polite live region of the step is the current caption, the one a
// screen reader announces. The outgoing text is a picture only.
export function BuildingCaption({ text }: { text: string }) {
  const { reduced, base } = useMotion()
  const { fontScale } = useWindowDimensions()
  const [cur, setCur] = useState(text)
  const [prev, setPrev] = useState<string | null>(null)
  if (text !== cur) {
    setPrev(cur)
    setCur(text)
  }
  const progress = useSharedValue(1)
  useEffect(() => {
    if (prev === null) return
    progress.value = 0
    progress.value = withTiming(1, { duration: base, easing: EASING.enter })
    return () => cancelAnimation(progress)
  }, [cur, prev, base, progress])
  const slide = reduced ? 0 : SLIDE_PX
  const incoming = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateY: (1 - progress.value) * slide }] }))
  const outgoing = useAnimatedStyle(() => ({ opacity: 1 - progress.value, transform: [{ translateY: -progress.value * slide }] }))
  const height = Math.ceil(LINE * 2 * Math.min(Math.max(fontScale, 1), 2))
  // The headings' face without a heading's role: it is a status.
  const text2 = { fontFamily: 'Outfit_700Bold', fontSize: 20, lineHeight: LINE, letterSpacing: -0.3, textAlign: 'center' as const }
  return (
    <View testID="building-caption" style={{ height, justifyContent: 'center' }}>
      {prev !== null ? (
        <Animated.View testID="building-caption-prev" pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', left: 0, right: 0 }, outgoing]}>
          <AppText variant="subheading" numberOfLines={2} style={text2}>{prev}</AppText>
        </Animated.View>
      ) : null}
      <Animated.View style={incoming}>
        <AppText variant="subheading" numberOfLines={2} style={text2} accessibilityLiveRegion="polite">{cur}</AppText>
      </Animated.View>
    </View>
  )
}
