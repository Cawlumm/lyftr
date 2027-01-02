// The hop as drawn frames, where the artist has delivered them (format: the goals' hop-format note).
// Until a set is here the still picture is moved instead.
import type { ImageSourcePropType } from 'react-native'
import type { Gear } from './rewards'

/** One drawing, shown from `from` (a share of the hop, 0 to 1) until the next one's. The app moves
 *  him only between `CROUCH` and `LAND` (walk.ts): frames before are on the ground, frames from there
 *  to about halfway are rising, the rest of the flight travels and comes down, and frames from `LAND`
 *  on are on the ground again. */
export interface HopFrame { source: ImageSourcePropType; from: number }

export interface HopSet {
  /** In the order shown, the first from 0, each later than the one before. */
  frames: readonly HopFrame[]
  /** The way he looks as drawn. */
  faces: 'left' | 'right'
  /** He may be turned over for a hop the other way. */
  mirror: boolean
}

// Draft drawings. Timing: the artist's, over one hop of `HOP_MS`.
export const HOP_SETS: Partial<Record<Gear | 'none', HopSet>> = {
  none: {
    faces: 'left',
    // They read both ways as they are.
    mirror: false,
    frames: [
      { from: 0, source: require('../../../assets/goals/hop/hop-none-01.webp') },
      { from: 0.1, source: require('../../../assets/goals/hop/hop-none-02.webp') },
      { from: 0.21, source: require('../../../assets/goals/hop/hop-none-03.webp') },
      { from: 0.29, source: require('../../../assets/goals/hop/hop-none-04.webp') },
      { from: 0.41, source: require('../../../assets/goals/hop/hop-none-05.webp') },
      { from: 0.56, source: require('../../../assets/goals/hop/hop-none-06.webp') },
      { from: 0.68, source: require('../../../assets/goals/hop/hop-none-07.webp') },
      { from: 0.78, source: require('../../../assets/goals/hop/hop-none-08.webp') },
      { from: 0.89, source: require('../../../assets/goals/hop/hop-none-09.webp') },
    ],
  },
}

/** The set for what he wears: of the first thing on him, as the still pictures are chosen. */
export function hopSet(worn: readonly Gear[], sets: typeof HOP_SETS = HOP_SETS): HopSet | undefined {
  return sets[worn[0] ?? 'none']
}

/** -1 where he is turned over for a hop of `dx` to the side, else 1. */
export const turned = (set: Pick<HopSet, 'faces' | 'mirror'>, dx: number): 1 | -1 =>
  (set.mirror && (dx < 0 ? 'left' : 'right') !== set.faces ? -1 : 1)
