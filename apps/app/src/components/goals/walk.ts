// What the climb plays when it is opened and the person is further than it last showed, and when
// each part of it happens. Pure: no clock, no screen.

/** Where the climb last showed him: the step (one past the last once the goal is reached) and how
 *  full its plate stood. Step 0: the questions have just placed him, and nothing was shown yet. */
export interface Shown { step: number; fill: number }

export type Walk =
  /** The same step, its plate fuller. */
  | { kind: 'fill'; fill: number }
  /** Placed at the first step: he only arrives. */
  | { kind: 'arrive' }
  /** From an earlier step up to the one he is on now. */
  | { kind: 'walk'; from: number; fill: number }

/** Nothing with no record (progress that was there before there was one), and nothing downwards. */
export function planWalk(last: Shown | undefined, now: Shown): Walk | null {
  if (!last) return null
  if (last.step === 0) return now.step > 1 ? { kind: 'walk', from: 1, fill: 0 } : { kind: 'arrive' }
  if (now.step > last.step) return { kind: 'walk', from: last.step, fill: last.fill }
  if (now.step === last.step && now.fill > last.fill + 0.005) return { kind: 'fill', fill: last.fill }
  return null
}

/** A part of the walk: when it starts and ends, in ms. */
export type Span = readonly [number, number]

/** One step left behind: its plate fills, is checked, the dots above it light and he hops on. */
export interface Leg {
  step: number
  fill: Span
  check: Span
  dots: Span
  /** None from the last step: the dots run on to the goal and he stays. */
  hop: Span | null
}

export interface Timeline {
  legs: Leg[]
  /** The new plate's fill and the bubble. */
  settle: Span
  total: number
}

const SETTLE = 350

/** A hop: he crouches until here, is in the air, and from here on lands. Shares of its span. */
export const CROUCH = 0.29
export const LAND = 0.68
/** One hop, crouch to upright: the drawn frames' own pace. */
export const HOP_MS = 730
/** Before the first hop: the plate fills, is checked and its dots light. */
const LEAD_MS = 450
/** When a hop touches its plate. */
export function landing([a, b]: Span): number {
  'worklet'
  return a + (b - a) * LAND
}

/** The drawn frame on show at `t`, counted in `starts` (each frame's share of the hop, from 0), or
 *  -1 while he hops nowhere. */
export function frameAt(t: number, hops: readonly Span[], starts: readonly number[]): number {
  'worklet'
  for (let h = 0; h < hops.length; h++) {
    const [a, b] = hops[h]
    if (t < a || t >= b) continue
    const k = (t - a) / (b - a)
    let frame = 0
    while (frame < starts.length - 1 && k >= starts[frame + 1]) frame++
    return frame
  }
  return -1
}

/** `of` is the number of steps. One step takes about 1.5 s; seven about 5 s. */
export function timeline(walk: Walk, to: number, of: number): Timeline {
  if (walk.kind !== 'walk') {
    const total = walk.kind === 'fill' ? 700 : 600
    return { legs: [], settle: [0, total], total }
  }
  const steps = Array.from({ length: Math.max(0, to - walk.from) }, (_, i) => walk.from + i)
  // An even pace: one hop straight after another, and each plate fills as he lands on it.
  const legs = steps.map((step, i): Leg => {
    const span = (a: number, b: number): Span => [HOP_MS * i + a, HOP_MS * i + b]
    return { step, fill: span(150, 420), check: span(330, 520), dots: span(350, 660), hop: step < of ? span(LEAD_MS, LEAD_MS + HOP_MS) : null }
  })
  const last = legs.at(-1)
  const at = last ? (last.hop ?? last.dots)[1] : 0
  return { legs, settle: [at, at + SETTLE], total: at + SETTLE }
}

/** How far through a span `t` is, 0 to 1. */
export function through(t: number, [from, to]: Span): number {
  'worklet'
  return to <= from ? (t >= to ? 1 : 0) : Math.max(0, Math.min(1, (t - from) / (to - from)))
}
