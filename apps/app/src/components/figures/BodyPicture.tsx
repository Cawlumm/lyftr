import { Pressable, View, type GestureResponderEvent } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { bodyMuscles, type Trained, type Worked } from './bodyMuscles'
import { BODY_SHAPE, CANVAS, FOCUS, muscleAt, type Side } from './bodyShapes'
import { OUTLINES } from './outlines.generated'
import { useBodyTone } from './tone'

interface Drawn { side: Side; worked: Worked; width: number; height: number }

// The outlines, the resting ones in one piece and each worked muscle in its own. `from` and `tall` are the
// part shown, on the outlines' canvas.
function Outlines({ side, worked, width, height, from, tall }: Drawn & { from: number; tall: number }) {
  const tone = useBodyTone()
  const colour = (m: string) => (worked.main.includes(m) ? (worked.step ? tone.steps[worked.step[m]] : tone.main) : worked.also.includes(m) ? tone.also : undefined)
  const pieces = new Map<string, string>()
  let rest = ''
  for (const [muscle, d] of Object.entries(OUTLINES[side])) {
    // The small muscle above the hip goes with the glutes where nothing is said of it.
    const m = muscle === 'abductors' && !colour(muscle) ? 'glutes' : muscle
    if (colour(m)) pieces.set(m, (pieces.get(m) ?? '') + d)
    else rest += d
  }
  const wide = (tall * width) / height
  return (
    <Svg width={width} height={height} viewBox={`${CANVAS[side][0] + (CANVAS[side][2] - wide) / 2} ${from} ${wide} ${tall}`}>
      {[...pieces].map(([m, d]) => <Path key={m} testID={`body-${side}-${m}`} d={d} fill={colour(m)} />)}
      {/* Last, so that the head covers the top of the neck. */}
      <Path d={rest} fill={tone.rest} />
    </Svg>
  )
}

/** One side of the app's body, the worked muscles in orange. Decoration: the words beside it name them. */
export function BodySide({ side, height, worked, onPick }: {
  side: Side
  height: number
  worked: Worked
  /** By touch or mouse only: the same choice is a list of names beside it. */
  onPick?: (muscle: string) => void
}) {
  const box = { width: height * BODY_SHAPE, height }
  const press = ({ nativeEvent }: GestureResponderEvent) => {
    // A browser's click says where it was as offsetX.
    const at = nativeEvent as unknown as { locationX?: number; locationY?: number; offsetX: number; offsetY: number }
    const muscle = muscleAt(side, (at.locationX ?? at.offsetX) / box.width, (at.locationY ?? at.offsetY) / height)
    if (muscle) onPick?.(muscle)
  }
  const picture = (
    <View testID={`body-${side}`} style={[box, { pointerEvents: 'none' }]}>
      <Outlines side={side} worked={worked} {...box} from={CANVAS[side][1]} tall={CANVAS[side][3]} />
    </View>
  )
  return onPick ? <Pressable testID={`body-${side}-tap`} accessible={false} focusable={false} tabIndex={-1} onPress={press} style={box}>{picture}</Pressable> : picture
}

/** Front and back beside each other, for an exercise. */
export function BodyFigures({ exercise, height }: { exercise: Trained; height: number }) {
  const worked = bodyMuscles(exercise)
  if (!worked) return null
  return (
    <View testID="body-figures" className="flex-row justify-center" style={{ gap: height * 0.04 }}>
      <BodySide side="front" height={height} worked={worked} />
      <BodySide side="back" height={height} worked={worked} />
    </View>
  )
}

// How much of the body's height a small box shows: a muscle with what is around it.
const NEAR = 0.4

/** For a small box: the side the main muscle is on, close up around it. */
export function BodyCloseUp({ exercise, width, height }: { exercise: Trained; width: number; height: number }) {
  const worked = bodyMuscles(exercise)
  if (!worked) return null
  const { side, y } = FOCUS[worked.main[0]]
  const [, top, , whole] = CANVAS[side]
  const from = top + whole * Math.min(1 - NEAR, Math.max(0, y - NEAR / 2))
  return (
    <View testID="body-close-up" className="overflow-hidden" style={{ width, height, pointerEvents: 'none' }}>
      <Outlines side={side} worked={worked} width={width} height={height} from={from} tall={whole * NEAR} />
    </View>
  )
}
