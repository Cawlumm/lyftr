import type { ObjectKey } from '../ui/objects'
import { EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS } from './options'
import { PLACE_OPTIONS } from './places'
import { preloadPlates, preloadObjects } from './preloadArt'
import { STEPS, type StepKey } from './useOnboardingFlow'

const keysOf = (rows: readonly { objectKey: ObjectKey }[]) => rows.map((r) => r.objectKey)

const STEP_OBJECTS: Partial<Record<StepKey, readonly ObjectKey[]>> = {
  goal: keysOf(GOAL_OPTIONS),
  experience: keysOf(EXPERIENCE_OPTIONS),
  // The full list's objects too: it is one tap away, and the last step draws from the same set.
  where: [...keysOf(PLACE_OPTIONS), ...keysOf(EQUIPMENT_CHOICES)],
}

/** The first question's pictures, for the screen before it: people type there long enough. */
export function preloadFirstStepArt(): void {
  void preloadPlates()
  void preloadObjects(STEP_OBJECTS.goal!)
}

// Starts every picture the flow will draw: the step on screen first, then the steps after it in
// order, one step's pictures at a time so the current screen is never queued behind a later one.
// The plates' faces go in parallel from the start: the first answer turns into a pair of them.
export function preloadOnboardingArt(from: StepKey): Promise<void> {
  void preloadPlates()
  const start = Math.max(0, STEPS.indexOf(from))
  const order = [...STEPS.slice(start), ...STEPS.slice(0, start)]
  return order.reduce<Promise<void>>((chain, step) => {
    const keys = STEP_OBJECTS[step]
    return keys ? chain.then(() => preloadObjects(keys)) : chain
  }, Promise.resolve())
}
