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
  /** A plate still to come: pale on a light page, an unlit blue on a dark one. */
  planned: { light: require('../../../assets/rack/flat-pale.webp'), dark: require('../../../assets/rack/flat-night.webp') },
  /** The picture's box, the plate's thickness in it, and how far down the peg's hole is. */
  width: 50,
  height: 30,
  /** From one plate of a stack to the next, and the least a crowded peg squeezes it to. */
  pitch: 10.4,
  minPitch: 5.5,
  hole: 10,
} as const

/** How faint a planned stack is. Set on the stack, not on each plate, or they shine through. */
export const PLANNED_OPACITY = { light: { plan: 0.9, later: 0.42 }, dark: { plan: 1, later: 0.45 } } as const

/** The board everything stands on. */
export const PLANK = ['#4A66B8', '#2C4488'] as const

/** A new colour for each exercise of a workout. Never cream, which means a new best. The violet
 *  pictures (here and in assets/lift) are the blue ones with their felt turned violet. */
export const RACK_COLOURS: readonly RackColour[] = ['bright', 'dark', 'blue', 'violet', 'dark', 'bright']
