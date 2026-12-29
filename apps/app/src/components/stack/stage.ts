import { PLATE_ACROSS_CM, PLATE_CM, platesFor, reached, type HighThing } from './heights'

// Where everything stands in the picture, on one scale for heights. The plates and he himself are
// never drawn too small to see: far up they are wider than true, but no higher.
const LEAST_W = 34
const LEAST_FIGURE = 62
const FIGURE = 0.9
/** Of his picture's side: from the top of the handle to his soles. */
const TALL = 0.903
/** The plate's picture is so much higher than it is wide. */
export const PLATE_PICTURE = 58 / 132
/** His soles stand so far under the top of that picture. */
export const FEET = 0.115
/** Seen a little from above, the front of the lowest plate reaches so far under the ground's middle. */
const FRONT = 0.2
const UNDER = 4

export interface Stage {
  plates: number
  /** Points for a centimetre. */
  scale: number
  cx: number
  /** Width of a plate. */
  w: number
  /** Thickness of a plate. */
  pitch: number
  /** The side of his square picture, and his own height. */
  figure: number
  tall: number
  /** The ground, where the middle of the stack stands, and the top of the stack. */
  base: number
  top: number
  last?: HighThing
  next?: HighThing
}

/** Room over his head for a small hop. */
const OVER = 6

const highest = (plates: number, seen: number, alone?: boolean) => {
  // As it has to be on the day he gets there, so that nothing moves until then.
  const { next } = reached(seen)
  return (next && !alone ? platesFor(next) : plates) * PLATE_CM
}

/** The height a stack needs with its plates at their widest, and no more than there is. */
export const heightFor = (plates: number, { most, max, alone }: { most: number; max: number; alone?: boolean }): number =>
  Math.min(max, Math.ceil((highest(plates, plates, alone) + PLATE_ACROSS_CM * (FIGURE * TALL + FRONT)) * (most / PLATE_ACROSS_CM) + UNDER + OVER))

export interface StageBox { width: number; height: number; /** The middle of the stack. */ cx: number; /** The widest a plate is drawn. */ most: number }

/** `seen`: the number whose view this is, one lower while the plate that passes something arrives. `alone`: with nothing beside it to be as high as. */
export function stageOf({ plates, seen = plates, height, cx, most, alone }: { plates: number; seen?: number; alone?: boolean } & StageBox): Stage {
  const { last, next } = reached(seen)
  const high = highest(plates, seen, alone)
  const room = height - UNDER - OVER
  const whole = room / (high + PLATE_ACROSS_CM * (FIGURE * TALL + FRONT))
  const scale = Math.min(most / PLATE_ACROSS_CM, whole * PLATE_ACROSS_CM * FIGURE >= LEAST_FIGURE ? whole
    : (room - LEAST_FIGURE * TALL - Math.max(LEAST_W, whole * PLATE_ACROSS_CM) * FRONT) / high)
  const w = Math.max(LEAST_W, scale * PLATE_ACROSS_CM)
  const base = height - UNDER - w * FRONT
  const figure = Math.max(LEAST_FIGURE, w * FIGURE)
  return { plates, scale, cx, w, pitch: PLATE_CM * scale, figure, tall: figure * TALL, base, top: base - plates * PLATE_CM * scale, last, next }
}
