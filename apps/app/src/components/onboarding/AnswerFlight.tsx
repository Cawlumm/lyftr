import { Image, View } from 'react-native'
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from 'react-native-reanimated'
import { LYFTR_BAR as M } from '../../theme/lyftrMotion'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey } from '../ui/objects'
import { BAR_PARTS, COLORS, UNIT, type PartIndex, type Side } from '../ui/lyftrBar/shape'
import type { PartValues } from '../ui/lyftrBar/useLyftrBar'
import { PLATE_FACES } from './barArt'
import { objectPose, platePose, type BarPose } from './barPath'
import type { FlightValues } from './useBarMoves'

const COLOR = [COLORS.bright, COLORS.dark, COLORS.pale, COLORS.bright] as const
// The object is drawn at the largest card's size and scaled, so a new answer changes no layout.
const OBJECT = 144

interface Props {
  part: PartIndex
  values: PartValues
  flight: FlightValues
  pose: SharedValue<BarPose>
  width: number
}

// One plate in the air: its face while it is turned to us, its edge once it is side on.
function Plate({ part, side, values, flight, pose, width }: Props & { side: Side }) {
  const g = BAR_PARTS[part]
  const w = g.w * UNIT
  const h = g.h * UNIT
  const at = useDerivedValue(() => {
    const p = values.p.value
    if (values.kind.value !== 1 || flight.id.value === '' || p < M.flight.split || p >= (side < 0 ? M.flight.leftLands : 1)) return null
    return platePose(p, part, side, flight.from.value, flight.to.value, pose.value, width, flight.big.value)
  })
  const face = useAnimatedStyle(() => {
    const a = at.value
    if (!a || a.face === 0) return { opacity: 0 }
    return { opacity: 1, transform: [{ translateX: a.x - h / 2 }, { translateY: a.y - h / 2 }, { rotate: `${a.turn}deg` }, { scaleX: a.scaleX }, { scaleY: a.scaleY }] }
  })
  const edge = useAnimatedStyle(() => {
    const a = at.value
    if (!a || a.face > 0) return { opacity: 0 }
    return { opacity: 1, transform: [{ translateX: a.x - w / 2 }, { translateY: a.y - h / 2 }, { rotate: `${a.turn}deg` }, { scaleX: a.scaleX }, { scaleY: a.scaleY }] }
  })
  return (
    <>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: w, height: h, borderRadius: g.r * UNIT, backgroundColor: COLOR[part], opacity: 0 }, edge]} />
      <Animated.Image source={PLATE_FACES[part]} style={[{ position: 'absolute', left: 0, top: 0, width: h, height: h, opacity: 0 }, face]} />
    </>
  )
}

// One answer between its card and the bar, drawn over everything: the card's own object, then the
// pair of plates it turns into.
export function AnswerFlight({ object, ...props }: Props & { object: { key: ObjectKey; size: number } | null }) {
  const { values, flight } = props
  const size = object?.size ?? OBJECT
  const style = useAnimatedStyle(() => {
    const p = values.p.value
    if (values.kind.value !== 1 || flight.id.value === '' || p <= 0 || p >= M.flight.split) return { opacity: 0 }
    const a = objectPose(p, flight.from.value, flight.to.value, size / OBJECT)
    return { opacity: 1, transform: [{ translateX: a.x - OBJECT / 2 }, { translateY: a.y - OBJECT / 2 }, { rotate: `${a.turn}deg` }, { scaleX: a.scaleX }, { scaleY: a.scaleY }] }
  })
  const source = object ? OBJECT_IMAGES[object.key] : undefined
  return (
    <>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: OBJECT, height: OBJECT, opacity: 0 }, style]}>
        {source ? <Image source={source} style={{ width: OBJECT, height: OBJECT }} resizeMode="contain" /> : <View />}
      </Animated.View>
      <Plate {...props} side={-1} />
      <Plate {...props} side={1} />
    </>
  )
}
