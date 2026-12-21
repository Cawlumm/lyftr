import { LYFTR_BAR } from '../../theme/lyftrMotion'
import { BAR_LENGTH, BAR_PARTS, BAR_THICKNESS, UNIT, type PartIndex, type Side } from '../ui/lyftrBar/shape'

// Where an answer is on its way from its card to the bar, as pure functions of one number, `p`: 0
// on the card, 1 on the bar. Turning back is the same path the other way, so an answer caught in
// the air is always somewhere sensible. All of it runs on the UI thread, in stage coordinates.

const F = LYFTR_BAR.flight
export const BIG_SCALE = 1
const EDGE_PX = 24
const EDGE_BIG_PX = 40

export interface Point {
  x: number
  y: number
}
/** The bar as it is this instant. `angle` in radians, `ride` the plates' own offset in icon units. */
export interface BarPose extends Point {
  scale: number
  angle: number
  ride: number
}
export interface Placed extends Point {
  /** Degrees. */
  turn: number
  scaleX: number
  scaleY: number
}

const clamp01 = (x: number): number => {
  'worklet'
  return Math.min(1, Math.max(0, x))
}
const mix = (a: number, b: number, t: number): number => {
  'worklet'
  return a + (b - a) * t
}

/** Where a landed plate sits on the bar. */
export function seatOf(part: PartIndex, side: Side, bar: BarPose): Point {
  'worklet'
  const g = BAR_PARTS[part]
  const lx = side * (50 - g.x - g.w / 2) * UNIT * bar.scale
  const ly = bar.ride * UNIT * bar.scale
  return { x: bar.x + lx * Math.cos(bar.angle) - ly * Math.sin(bar.angle), y: bar.y + lx * Math.sin(bar.angle) + ly * Math.cos(bar.angle) }
}

/** Where the object, by then edge on, becomes two plates. */
export function splitPoint(from: Point, to: Point): Point {
  'worklet'
  return { x: mix(from.x, to.x, 0.42), y: mix(from.y, to.y, 0.46) }
}

/** The card's own object, for p below `flight.split`. Its first pose is the picked card's. */
export function objectPose(p: number, from: Point, to: Point, size: number): Placed {
  'worklet'
  const t = clamp01(p / F.split)
  const s = splitPoint(from, to)
  const go = t < 0.28 ? 0 : ((t - 0.28) / 0.72) ** 1.55
  const lift = clamp01(t / 0.4)
  const up = 1 - (1 - lift) * (1 - lift)
  const turned = t < 0.3 ? 0 : ((t - 0.3) / 0.7) ** 1.3
  const scale = size * mix(1.08, 1.22, up) * mix(1, 0.92, go)
  return {
    x: mix(from.x, s.x, go),
    y: mix(from.y, s.y, go) - 16 * up * (1 - go),
    turn: mix(-3, -16, t),
    scaleX: scale * Math.max(0.12, Math.cos((turned * Math.PI) / 2)),
    scaleY: scale,
  }
}

/** One plate, for p from `flight.split` to its landing. `face` 0 means it is edge on. */
export function platePose(p: number, part: PartIndex, side: Side, from: Point, to: Point, bar: BarPose, width: number, big: boolean): Placed & { face: number } {
  'worklet'
  const g = BAR_PARTS[part]
  const lands = side < 0 ? F.leftLands : 1
  const q = clamp01((p - F.split) / (lands - F.split))
  const s = splitPoint(from, to)
  const seat = seatOf(part, side, bar)
  // Out past the bar's end and in along it, but never off the screen.
  const tip = (BAR_LENGTH / 2 + BAR_THICKNESS / 2) * UNIT * bar.scale
  const room = (side < 0 ? seat.x : width - seat.x) - (big ? EDGE_BIG_PX : EDGE_PX)
  const reach = Math.max(0, Math.min(Math.max(tip - Math.abs(seat.x - bar.x) + 22, 44), room))
  const ax = seat.x + side * Math.max(0, Math.min(reach * 1.25, room))
  const ay = mix(s.y, seat.y, 0.3)
  const bx = seat.x + side * reach
  const u = q * (0.72 + 0.28 * q)
  const v = 1 - u
  const along = (p0: number, p1: number, p2: number, p3: number) => v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3
  const scale = mix(Math.max(bar.scale, 80 / (g.h * UNIT)), bar.scale, 1 - (1 - q) * (1 - q))
  const face = Math.sin(Math.PI * clamp01(q / (big ? F.shutBig : F.shut))) ** 0.8 * F.face
  const flat = face <= g.w / g.h
  return {
    x: along(s.x, ax, bx, seat.x),
    y: along(s.y, ay, seat.y, seat.y),
    turn: mix(-16, (bar.angle * 180) / Math.PI, q) + side * 20 * Math.sin(Math.PI * q),
    scaleX: flat ? scale : scale * face,
    scaleY: scale,
    face: flat ? 0 : face,
  }
}

/** How long an answer takes from `from` to `to`. */
export function flightMs(from: Point, to: Point): number {
  return Math.min(F.maxMs, F.ms + Math.max(0, Math.hypot(from.x - to.x, from.y - to.y) - F.freePx) * F.msPerPx)
}

export interface StageSize {
  width: number
  height: number
  top: number
  bottom: number
}

export const isCompact = (s: StageSize): boolean => s.height - s.top - s.bottom < LYFTR_BAR.header.compactUnder

/** The bar's place in the header, and the height the header takes, below the safe area. */
export function headerHome(s: StageSize): Point & { scale: number; band: number } {
  const h = isCompact(s) ? LYFTR_BAR.header.compact : LYFTR_BAR.header
  return { x: s.width / 2, y: s.top + h.y, scale: h.width / BAR_LENGTH / UNIT, band: h.band }
}

export interface BigHome extends Point {
  /** Side of the app icon it lands as, px. */
  icon: number
  /** How high it can jump without covering the words above it, px. */
  jump: number
}

/** Where the bar hangs when there is no plan: lower if the words need the room. */
export function failedHome(s: StageSize, wordsEnd: number): Point & { scale: number } {
  return { x: s.width / 2, y: Math.max(LYFTR_BAR.failed.centre * s.height, wordsEnd + GAP + HALF_BAR), scale: 1 }
}

const GAP = 12
/** Half the height of the bar at full size, plates and all. */
export const HALF_BAR = 21 * UNIT
const ICON_MIN = 150
/** Full size, under words that end at `wordsEnd`: the usual height, or lower if they need the room. */
export function bigHome(s: StageSize, wordsEnd: number): BigHome {
  const usual = LYFTR_BAR.building.centre * s.height
  const widest = Math.min(LYFTR_BAR.ready.icon, s.width - 56)
  const icon = Math.max(Math.min(widest, ICON_MIN), Math.min(widest, 2 * (usual - wordsEnd - GAP)))
  const y = Math.max(usual, wordsEnd + GAP + icon / 2)
  const { jumpPx, jumpMinPx } = LYFTR_BAR.ready
  return { x: s.width / 2, y, icon, jump: Math.min(jumpPx, Math.max(jumpMinPx, y - wordsEnd - 18.5 * UNIT)) }
}
