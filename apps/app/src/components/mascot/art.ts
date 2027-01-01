// The shape of the drawn art. What there is of it: art.generated.ts, written by scripts/mascot-art.py.
export type Layer =
  | 'eyes-half' | 'eyes-closed' | 'eyes-happy' | 'eyes-open' | 'eyes-blank' | 'eyes-rim' | 'pupil-r' | 'pupil-l'
  | 'mouth-o' | 'mouth-smile' | 'brows-blank' | 'brow-r' | 'brow-l'

/** Left, top, width and height, in shares of the picture's side. */
export type Box = readonly [number, number, number, number]
/** Where a picture is cut out of the drawn square: left, top and side. */
export type Cut = readonly [number, number, number]

export interface Face {
  /** How far a pupil may move and stay in its eye, shares of the side. */
  reach: readonly [number, number]
  /** [left, up, right, down] from where it rests, left and up negative: for eyes that already look aside. */
  room?: readonly [number, number, number, number]
  layers: Partial<Record<Layer, { src: number; box: Box }>>
}
export interface Frames {
  /** How long each picture is up. */
  ms: readonly number[]
  cut: Cut
  files: readonly number[]
  /** How high each picture is carried, shares of its height: the pictures themselves stand still. */
  lift?: readonly number[]
  /** The pose it starts from and the pose it ends in; standing where it does not say. The turns between poses have two different ones, and only the pictures in between. */
  from?: string
  to?: string
  /** A joke: each picture has its own place, and is carried as high as it says instead of by the jump's curve. */
  cuts?: readonly Cut[]
}
export interface ArtData {
  cuts: Record<string, Cut>
  /** Poses the app has no other picture of. */
  bases: Record<string, number>
  faces: Record<string, Face>
  frames: Record<string, Frames>
  /** The movements that are jokes, in the order they take turns. */
  jokes: readonly string[]
}

/** Where a picture of another cut lies over a base: its square, in shares of the base's side. */
export function placeFrames(base: Cut, over: Cut): { left: number; top: number; side: number } {
  return { left: (over[0] - base[0]) / base[2], top: (over[1] - base[1]) / base[2], side: over[2] / base[2] }
}

/** How far a pupil moves for a look of -1 to 1 along one side. */
export function pupilShift(v: number, low: number, high: number): number {
  'worklet'
  return v >= 0 ? v * high : -v * low
}
