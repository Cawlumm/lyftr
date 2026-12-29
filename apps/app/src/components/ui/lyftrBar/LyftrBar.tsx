import { StyleSheet, View } from 'react-native'
import Animated, { interpolateColor, useAnimatedStyle } from 'react-native-reanimated'
import { useTheme } from '../../../theme/useTheme'
import { HIDDEN } from '../hidden'
import { LYFTR_BAR } from '../../../theme/lyftrMotion'
import { BAR_LEFT, BAR_LENGTH, BAR_PARTS, BAR_THICKNESS, COLORS, EXTRA_PART, PARTS, sag, UNIT, type PartIndex, type Side } from './shape'
import type { BarValues } from './useLyftrBar'

const SIZE = 100 * UNIT
// The bar is this many short pieces, each turned to the curve, so one number bends it. They overlap
// by a hair: less shows gaps, more shows beads where two soft edges stack.
const PIECES = 21
const STEP = BAR_LENGTH / PIECES
const LAP = 0.3
const SPARKS = 12
const SIDES: readonly Side[] = [-1, 1]
const DRAW_ORDER: readonly PartIndex[] = [3, 1, 0, 2]
const PART_COLOR = [COLORS.bright, COLORS.dark, COLORS.pale, COLORS.bright] as const
// The pale strip is the highlight on the bright plate: 40% white in the icon.
const SHINE = 0.45
// How far each part drifts out when they float, icon units.
const DRIFT = [2, 4.5, 2, 6] as const
// The bar in the mascot's hands (ui/brand/liftFrames), measured from its first picture: how far out each
// part sits, icon units, and how much smaller it is.
const HELD_OUT = [8.5, 4.9, 8.5, 4.9] as const
const HELD_SIZE = 0.56

function partBox(part: PartIndex, side: Side) {
  const g = BAR_PARTS[part]
  return {
    position: 'absolute' as const,
    left: (side < 0 ? g.x : 100 - g.x - g.w) * UNIT,
    top: (50 - g.h / 2) * UNIT,
    width: g.w * UNIT,
    height: g.h * UNIT,
    borderRadius: g.r * UNIT,
  }
}

function Piece({ index, bar, muted }: { index: number; bar: BarValues; muted: string }) {
  const before = index ? LAP : BAR_THICKNESS / 2
  const after = index < PIECES - 1 ? LAP : BAR_THICKNESS / 2
  const style = useAnimatedStyle(() => {
    const y0 = sag(index / PIECES, bar.bend.value)
    const y1 = sag((index + 1) / PIECES, bar.bend.value)
    return {
      transform: [
        { translateY: ((y0 + y1) / 2) * UNIT },
        { rotate: `${Math.atan2(y1 - y0, STEP)}rad` },
        { scaleX: Math.hypot(STEP, y1 - y0) / STEP },
      ],
    }
  })
  const ink = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(bar.grey.value, [0, 1], [interpolateColor(bar.pale.value, [0, 1], [COLORS.navy, COLORS.pale]), muted]) }))
  const round = (BAR_THICKNESS / 2) * UNIT
  // Only the two outer ends are longer, so every piece turns about the middle of its own stretch.
  return (
    <Animated.View
      style={[
        { position: 'absolute', left: (BAR_LEFT + index * STEP - Math.max(before, after)) * UNIT, top: (50 - BAR_THICKNESS / 2) * UNIT, width: (STEP + 2 * Math.max(before, after)) * UNIT, height: BAR_THICKNESS * UNIT },
        style,
      ]}
    >
      <Animated.View
        style={[{
          position: 'absolute', top: 0, bottom: 0, left: (Math.max(before, after) - before) * UNIT, right: (Math.max(before, after) - after) * UNIT,
          borderTopLeftRadius: index ? 0 : round, borderBottomLeftRadius: index ? 0 : round,
          borderTopRightRadius: index < PIECES - 1 ? 0 : round, borderBottomRightRadius: index < PIECES - 1 ? 0 : round,
        }, ink]}
      />
    </Animated.View>
  )
}

function Outline({ part, side, bar, width, color }: { part: PartIndex; side: Side; bar: BarValues; width: number; color: string }) {
  const { kind, p, opacity } = bar.parts[part]
  const style = useAnimatedStyle(() => {
    const filled = kind.value === 2 ? opacity.value : kind.value === 1 && p.value >= 1 ? opacity.value : 0
    return { opacity: bar.outlines.value * (part === 2 ? 0.3 : 0.6) * (1 - filled) }
  })
  return <Animated.View style={[partBox(part, side), part === 2 ? { backgroundColor: color } : { borderWidth: width, borderColor: color }, style]} />
}

function Part({ part, side, bar, isDark }: { part: PartIndex; side: Side; bar: BarValues; isDark: boolean }) {
  const { kind, p, opacity } = bar.parts[part]
  const style = useAnimatedStyle(() => {
    const landed = side < 0 ? LYFTR_BAR.flight.leftLands : 1
    let o = kind.value === 2 || (kind.value === 1 && p.value >= landed) ? opacity.value : 0
    const held = bar.held.value
    let x = side * (bar.apart.value * DRIFT[part] + held * HELD_OUT[part])
    let y = (bar.bend.value - bar.bendRest.value) * LYFTR_BAR.bend.ride - bar.apart.value * 2
    let turn = 0
    const t = bar.shed.value
    if (part === EXTRA_PART) o *= 1 - bar.tile.value
    else if (t < 1 && o === 0) {
      x += side * 16 * t
      y += 95 * t * t
      turn = side * 40 * t
      o = 1 - t * t * t
    }
    return { opacity: o * (part === 2 ? SHINE : 1), transform: [{ translateX: x * UNIT }, { translateY: y * UNIT }, { rotate: `${turn}deg` }, { scale: 1 + (HELD_SIZE - 1) * held }] }
  })
  const slate = useAnimatedStyle(() => ({ opacity: Math.max(kind.value === 2 ? bar.slate.value : 0, bar.grey.value) }))
  return (
    <Animated.View testID={`bar-part-${part}`} style={[partBox(part, side), { backgroundColor: PART_COLOR[part], overflow: 'hidden' }, style]}>
      {/* The bright plate alone is too pale on a white page to read as an edge. */}
      {part === 0 && !isDark ? <View style={[StyleSheet.absoluteFill, { borderRadius: BAR_PARTS[0].r * UNIT, borderWidth: 3, borderColor: COLORS.dark }]} /> : null}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: COLORS.slate[part] }, slate]} />
    </Animated.View>
  )
}

function Spark({ index, bar, isDark }: { index: number; bar: BarValues; isDark: boolean }) {
  const long = index % 3 === 0
  const angle = (index / SPARKS) * 2 * Math.PI + 0.26
  // From just outside the tile's edge outwards, so the ring follows the square.
  const edge = 50 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)))
  const w = (long ? 7.5 : 5) * UNIT
  const h = 2 * UNIT
  const style = useAnimatedStyle(() => {
    const s = bar.spark.value
    const r = edge * (0.94 + 0.3 * (1 - (1 - s) ** 3))
    return {
      opacity: s > 0 && s < 1 ? 1 : 0,
      transform: [{ translateX: Math.cos(angle) * r * UNIT }, { translateY: Math.sin(angle) * r * UNIT }, { rotate: `${angle}rad` }, { scaleX: Math.sin(Math.PI * s) }],
    }
  })
  const color = [COLORS.bright, isDark ? COLORS.pale : COLORS.navy, COLORS.dark][index % 3]
  return <Animated.View style={[{ position: 'absolute', left: SIZE / 2 - w / 2, top: SIZE / 2 - h / 2, width: w, height: h, borderRadius: h / 2, backgroundColor: color }, style]} />
}

// The barbell of the app icon, drawn from plain views at the icon's own proportions and placed by
// its centre within the parent. It draws the values it is given and moves nothing itself. A picture:
// what it means is said by the screen it is on.
export function LyftrBar({ bar, outlineScale, small = false }: { bar: BarValues; /** The scale outlines are seen at, so their line stays about a pixel. */ outlineScale: number; /** It never becomes the app icon: no tile, no sparks. */ small?: boolean }) {
  const { isDark, colors } = useTheme()
  const style = useAnimatedStyle(() => {
    const s = bar.squash.value
    return {
      opacity: bar.opacity.value,
      transform: [
        { translateX: bar.x.value - SIZE / 2 },
        { translateY: bar.y.value + bar.dip.value + bar.hop.value - SIZE / 2 },
        { rotate: `${bar.tilt.value + bar.rock.value}deg` },
        { scaleX: bar.scale.value * (1 + 0.045 * s) },
        { scaleY: bar.scale.value * (1 - 0.06 * s) },
      ],
    }
  })
  const tile = useAnimatedStyle(() => ({ opacity: bar.tile.value, transform: [{ scale: bar.tileScale.value }] }))
  const line = 1.15 / outlineScale
  return (
    <Animated.View testID="lyftr-bar" pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE }, style]} {...HIDDEN}>
      {small ? null : <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 22 * UNIT, backgroundColor: COLORS.navy, borderWidth: 1.5, borderColor: 'rgba(148,190,235,0.16)' }, tile]} />}
      {small ? null : Array.from({ length: SPARKS }, (_, i) => <Spark key={i} index={i} bar={bar} isDark={isDark} />)}
      {PARTS.map((part) => SIDES.map((side) => <Outline key={`${part}${side}`} part={part} side={side} bar={bar} width={line} color={colors.txMuted} />))}
      {Array.from({ length: PIECES }, (_, i) => <Piece key={i} index={i} bar={bar} muted={colors.txMuted} />)}
      {DRAW_ORDER.map((part) => SIDES.map((side) => <Part key={`${part}${side}`} part={part} side={side} bar={bar} isDark={isDark} />))}
    </Animated.View>
  )
}
