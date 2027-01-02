// The mascot wearing what was chosen; how each thing is drawn on him is the mascot's own (../mascot).
// A thing with no picture yet is earned all the same: its moment waits for the art.
import { useMemo } from 'react'
import type { ImageSourcePropType } from 'react-native'
import { drawnOn, Mascot, type Play } from '../mascot'
import type { MascotPose } from '../ui/brand'
import { GEAR, type Gear } from './rewards'
import { useGoalKept } from './store'

/** The small picture of the thing by itself, for the list. */
export const GEAR_SMALL: Partial<Record<Gear, ImageSourcePropType>> = {
  headband: require('../../../assets/goals/gear/gear-headband.webp'),
  belt: require('../../../assets/goals/gear/gear-belt.webp'),
  medal: require('../../../assets/goals/gear/gear-medal.webp'),
  patch: require('../../../assets/goals/gear/gear-patch.webp'),
  bag: require('../../../assets/goals/gear/gear-bag.webp'),
}

/** The pose its own page stands in: there is no page until there is a picture for it. */
export const EARNED_POSE: MascotPose = 'mascotBuddy'
export const hasPicture = (gear: Gear) => drawnOn(EARNED_POSE, gear)

export function useWorn(): Gear[] {
  const { worn, showGear } = useGoalKept()
  // A later app may have him wear what this one has no drawing of.
  const drawn = useMemo(() => worn.filter((g) => GEAR.includes(g)), [worn])
  return showGear ? drawn : []
}

export function GearedMascot({ pose, size, worn, play }: { pose: MascotPose; size: number; worn: readonly Gear[]; play?: Play | null }) {
  return <Mascot pose={pose} size={size} gear={worn} play={play} />
}
