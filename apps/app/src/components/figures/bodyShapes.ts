// The flat body: where its muscles are drawn, and which one a finger means. Its outlines are written by
// scripts/body-outlines.mjs, which also says which shape is which muscle.
import { OUTLINES } from './outlines.generated'

export type Side = 'front' | 'back'

/** What of the outlines' own canvas a side takes: x, y, width, height. */
export const CANVAS = { front: [44, 88, 640, 1262], back: [764, 88, 640, 1262] } as const
/** Width over height. */
export const BODY_SHAPE = CANVAS.front[2] / CANVAS.front[3]

/** Each muscle of the catalogue: the side it is seen best from, and how far down that side its middle is. */
export const FOCUS: Record<string, { side: Side; y: number }> = {
  abdominals: { side: 'front', y: 0.38 },
  abductors: { side: 'back', y: 0.44 },
  adductors: { side: 'front', y: 0.52 },
  biceps: { side: 'front', y: 0.29 },
  calves: { side: 'back', y: 0.83 },
  chest: { side: 'front', y: 0.23 },
  forearms: { side: 'front', y: 0.4 },
  glutes: { side: 'back', y: 0.49 },
  hamstrings: { side: 'back', y: 0.62 },
  lats: { side: 'back', y: 0.32 },
  'lower-back': { side: 'back', y: 0.38 },
  'middle-back': { side: 'back', y: 0.22 },
  neck: { side: 'back', y: 0.13 },
  quadriceps: { side: 'front', y: 0.57 },
  shoulders: { side: 'front', y: 0.21 },
  traps: { side: 'back', y: 0.24 },
  triceps: { side: 'back', y: 0.29 },
}

type Point = readonly [number, number]
// How many numbers a step of each command has; the last two are where it ends, from where it began.
const STEP: Record<string, number> = { M: 2, l: 2, q: 4, c: 6 }

/** The corners of one outline, a curve by its middle and its end: near enough for a finger. */
export function corners(d: string): Point[] {
  const out: Point[] = []
  let [x, y] = [0, 0]
  for (const [, command, rest] of d.matchAll(/([Mlqc])([^a-z]*)/g)) {
    const all = (rest.match(/-?\d+/g) ?? []).map(Number)
    for (let i = 0; i < all.length; i += STEP[command]) {
      const n = all.slice(i, i + STEP[command])
      const [dx, dy] = n.slice(-2)
      if (command === 'q') out.push([x + n[0] / 2 + dx / 4, y + n[1] / 2 + dy / 4])
      if (command === 'c') out.push([x + (3 * (n[0] + n[2]) + dx) / 8, y + (3 * (n[1] + n[3]) + dy) / 8])
      // An outline's start is where it is on the canvas, and the first of its own.
      x = command === 'M' ? dx : x + dx
      y = command === 'M' ? dy : y + dy
      out.push([x, y])
    }
  }
  return out
}

/** The outlines of a side, one by one, each with what it is: a muscle, or `rest`. */
export const outlinesOf = (side: Side) =>
  Object.entries(OUTLINES[side]).flatMap(([muscle, d]) => (d.match(/M[^M]*/g) ?? []).map((one) => ({ muscle, points: corners(one) })))

// How far beside a muscle a finger still means it, on the outlines' canvas.
const REACH = 40

/** How far a point is from an outline: 0 inside it. */
function away(points: Point[], x: number, y: number): number {
  let inside = false
  let near = Infinity
  points.forEach(([bx, by], i) => {
    const [ax, ay] = points[(i || points.length) - 1]
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
    const [w, h] = [bx - ax, by - ay]
    const t = Math.max(0, Math.min(1, ((x - ax) * w + (y - ay) * h) / (w * w + h * h || 1)))
    near = Math.min(near, Math.hypot(x - ax - t * w, y - ay - t * h))
  })
  return inside ? 0 : near
}

let outlines: Record<Side, ReturnType<typeof outlinesOf>> | undefined

/** The muscle at a point of a side, both from 0 to 1; undefined on the head, a hand or beside the body. */
export function muscleAt(side: Side, x: number, y: number): string | undefined {
  outlines ??= { front: outlinesOf('front'), back: outlinesOf('back') }
  const [left, top, width, height] = CANVAS[side]
  let best: { far: number; muscle?: string } = { far: REACH }
  for (const { points, muscle } of outlines[side]) {
    const far = away(points, left + x * width, top + y * height)
    if (far < best.far) best = { far, muscle }
  }
  return best.muscle === 'rest' ? undefined : best.muscle
}
