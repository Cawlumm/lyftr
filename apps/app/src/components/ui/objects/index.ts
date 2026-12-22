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
