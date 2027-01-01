import { setInputs, type TrackingType } from '@lyftr/shared'

// The felt objects, by name. Each is a rendered picture (assets/objects, see images.ts); the
// registry is the list of valid keys, and null means there is no vector fallback.
export const OBJECTS = {
  barbell: null,
  bands: null,
  'calendar-check': null,
  dumbbell: null,
  kettlebell: null,
  cable: null,
  bench: null,
  bodyweight: null,
  'medicine-ball': null,
  'ez-bar': null,
  'exercise-ball': null,
  'barbell-empty': null,
  'barbell-light': null,
  plates: null,
  shoe: null,
  home: null,
  'gym-bag': null,
} as const

export type ObjectKey = keyof typeof OBJECTS

/** What a set with no reps to count is drawn as, whatever its gear: a run on foot is a shoe, a hold a mat.
 *  A hold or a carry with a weight keeps its gear (null), unless that is the body alone. */
export function timedObject(type: TrackingType, bodyOnly: boolean): 'shoe' | 'bodyweight' | null {
  const asks = setInputs(type)
  if (asks.reps) return null
  // A bike or a rower is a distance too, and no shoe: it keeps its gear.
  if (asks.distance) return bodyOnly ? 'shoe' : null
  return !asks.weight || bodyOnly ? 'bodyweight' : null
}
