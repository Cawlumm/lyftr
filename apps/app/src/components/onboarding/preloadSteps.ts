import type { ObjectKey } from '../ui/objects'
import { EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS } from './options'
import { PLACE_OPTIONS } from './places'
import { preloadBuildingLayers, preloadObjects } from './preloadArt'
import { STEPS, type StepKey } from './useOnboardingFlow'

const keysOf = (rows: readonly { objectKey: ObjectKey }[]) => rows.map((r) => r.objectKey)

const STEP_OBJECTS: Partial<Record<StepKey, readonly ObjectKey[]>> = {
  goal: keysOf(GOAL_OPTIONS),
  training: keysOf(EXPERIENCE_OPTIONS),
  // The full list's objects too: it is one tap away, and the last step draws from the same set.
  where: [...keysOf(PLACE_OPTIONS), ...keysOf(EQUIPMENT_CHOICES)],
}

// Starts every picture the flow will draw: the step on screen first, then the steps after it in
// order, one step's pictures at a time so the current screen is never queued behind a later one.
// The five bar layers go in parallel from the start: they are the slowest to arrive and the
// building step cannot begin without them.
export function preloadOnboardingArt(from: StepKey): Promise<void> {
  void preloadBuildingLayers()
  const start = Math.max(0, STEPS.indexOf(from))
  const order = [...STEPS.slice(start), ...STEPS.slice(0, start)]
  return order.reduce<Promise<void>>((chain, step) => {
    const keys = STEP_OBJECTS[step]
    return keys ? chain.then(() => preloadObjects(keys)) : chain
  }, Promise.resolve())
}
