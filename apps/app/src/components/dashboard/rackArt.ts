// The plate pictures of Home's rack: the one place that names them (scripts/sync-rack-art.mjs copies
// them in). Felt, lying on a peg, at 3x (150 x 90 for a 50 x 30 plate). Static requires: a dynamic import() fails on
// native in Expo Go without dev mode.
export type RackColour = 'bright' | 'dark' | 'blue' | 'violet'

export const RACK_PLATE = {
  image: {
    bright: require('../../../assets/rack/flat-bright.webp'),
    dark: require('../../../assets/rack/flat-dark.webp'),
    blue: require('../../../assets/rack/flat-blue.webp'),
    violet: require('../../../assets/rack/flat-violet.webp'),
  },
  /** The picture's box, the plate's thickness in it, and how far down the peg's hole is. */
  width: 50,
  height: 30,
  /** From one plate of a stack to the next, and the least a crowded peg squeezes it to. */
  pitch: 10.4,
  minPitch: 5.5,
  hole: 10,
} as const

/** The board everything stands on. */
export const PLANK = ['#4A66B8', '#2C4488'] as const

/** A new colour for each exercise of a workout. Never cream, which means a new best. */
export const RACK_COLOURS: readonly RackColour[] = ['bright', 'dark', 'blue', 'violet', 'dark', 'bright']
