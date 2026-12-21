// The clay objects, by name. Each is a rendered picture (assets/objects, see images.ts); the
// registry is the list of valid keys, and null means there is no vector fallback.
export const OBJECTS = {
  'plate-lb': null,
  'plate-kg': null,
  'tape-measure': null,
  barbell: null,
  bands: null,
  'dumbbell-heavy': null,
  'calendar-check': null,
  dumbbell: null,
  kettlebell: null,
  cable: null,
  bench: null,
  bodyweight: null,
  'medicine-ball': null,
  'ez-bar': null,
  'exercise-ball': null,
  'foam-roll': null,
  other: null,
} as const

export type ObjectKey = keyof typeof OBJECTS
