// The mascot on the Pro pages: he comes up from behind the sheet, or jumps when Pro is on. He takes
// whatever height the page leaves him, so the page fits one screen where it can.
import { useEffect } from 'react'
import { useWindowDimensions, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import { BRAND_IMAGES, type MascotPose } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { useKeptHeight, useTall } from './useMeasured'

const MIN = 170
const MAX = 300

interface Props {
  pose: MascotPose
  /** He jumps where he stands; otherwise he comes up from below. */
  jumps?: boolean
  /** The share of the picture that stands behind what follows it. */
  behind?: number
}

export function Mascot({ pose, jumps = false, behind = 0 }: Props) {
  const { width } = useWindowDimensions()
  const [room, setRoom] = useKeptHeight(`mascot|${pose}`, 0)
  const measured = useTall(setRoom)
  const max = Math.min(MAX, width * 0.72)
  const size = room ? Math.round(Math.max(MIN, Math.min(max, room / (1 - behind)))) : 0
  return (
    <View
      testID="pro-mascot"
      {...HIDDEN}
      pointerEvents="none"
      className="items-center"
      style={{ flexGrow: 1, minHeight: MIN * (1 - behind) }}
      {...measured}
    >
      {size ? <Figure pose={pose} jumps={jumps} size={size} bottom={-size * behind} /> : null}
    </View>
  )
}

function Figure({ pose, jumps, size, bottom }: { pose: MascotPose; jumps: boolean; size: number; bottom: number }) {
  const { reduced } = useMotion()
  const y = useSharedValue(reduced || jumps ? 0 : size * PRO_MOTION.rise.from)

  useEffect(() => {
    if (reduced) {
      y.value = 0
      return
    }
    if (!jumps) {
      y.value = withTiming(0, { duration: PRO_MOTION.rise.ms, easing: Easing.out(Easing.back(1.2)) })
      return
    }
    const { height, up, down } = PRO_MOTION.jump
    const to = (px: number, ms: number, easing: typeof Easing.quad) => withTiming(px, { duration: ms, easing: px ? Easing.out(easing) : Easing.in(easing) })
    y.value = withSequence(to(-height, up, Easing.quad), to(0, down, Easing.quad), to(-height / 3, up / 2, Easing.quad), to(0, down / 2, Easing.quad))
  }, [jumps, reduced, y])

  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return (
    <Animated.Image
      source={BRAND_IMAGES[pose]}
      resizeMode="contain"
      fadeDuration={0}
      style={[{ position: 'absolute', bottom, width: size, height: size }, moving]}
    />
  )
}
