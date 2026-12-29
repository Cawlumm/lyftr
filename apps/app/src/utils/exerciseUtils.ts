import { categoryLabel, equipmentLabel, muscleChipLabel, muscleLabel, resolveMuscleSlugs, titleCase } from '@lyftr/shared'

// Mobile's half of exercise presentation: the react-native-body-highlighter slug table. The
// equipment and muscle labels and the lookup rule are shared — see
// packages/shared/src/utils/exerciseUtils.ts for why the table is not.
export { categoryLabel, equipmentLabel, muscleChipLabel, muscleLabel, titleCase }

// react-native-body-highlighter's slug set: a single 'deltoids' (no front/back split)
// and no 'abductors'/'middle-back', so those remap to the nearest available part. Slugs
// stay plain strings (the diagram component casts to the library's Slug type) so this
// util doesn't depend on the library.
const MUSCLE_TO_BODY_SLUG: Record<string, string[]> = {
  chest: ['chest'],
  back: ['upper-back', 'lower-back'],
  'upper back': ['upper-back'],
  'middle back': ['upper-back'], // RN lib has no 'middle-back'
  'middle-back': ['upper-back'],
  'lower back': ['lower-back'],
  'lower-back': ['lower-back'],
  lats: ['upper-back'],
  shoulders: ['deltoids'],
  deltoids: ['deltoids'],
  'anterior deltoid': ['deltoids'],
  'front deltoid': ['deltoids'],
  'posterior deltoid': ['deltoids'],
  'rear deltoid': ['deltoids'],
  biceps: ['biceps'],
  triceps: ['triceps'],
  forearms: ['forearm'],
  forearm: ['forearm'],
  traps: ['trapezius'],
  trapezius: ['trapezius'],
  neck: ['neck'],
  rhomboids: ['upper-back'],
  legs: ['quadriceps', 'hamstring', 'calves', 'gluteal'],
  quadriceps: ['quadriceps'],
  hamstrings: ['hamstring'],
  hamstring: ['hamstring'],
  glutes: ['gluteal'],
  gluteal: ['gluteal'],
  calves: ['calves'],
  adductors: ['adductors'],
  abductors: ['gluteal'], // hip abductor ≈ glute; RN lib has no 'abductors'
  'hip flexors': ['adductors'],
  abdominals: ['abs'],
  abs: ['abs'],
  core: ['abs', 'obliques'],
  obliques: ['obliques'],
  'serratus anterior': ['abs'],
  'spinal erectors': ['lower-back'],
  erectors: ['lower-back'],
}

export const muscleToBodySlugs = (m: string): string[] => resolveMuscleSlugs(m, MUSCLE_TO_BODY_SLUG)

// The body map's reverse lookup: a tapped region to the one muscle of ours it selects. Where a
// region stands for several (the upper back is lats, middle back and rhomboids) the most
// specific visible one wins, and the list view stays the precise way to say another. Regions
// that are not a muscle group we offer (head, hands, feet, knees, ankles) select nothing.
const BODY_SLUG_TO_MUSCLE: Record<string, string> = {
  abs: 'abdominals',
  obliques: 'abdominals',
  adductors: 'adductors',
  biceps: 'biceps',
  calves: 'calves',
  tibialis: 'calves',
  chest: 'chest',
  deltoids: 'shoulders',
  forearm: 'forearms',
  gluteal: 'glutes',
  hamstring: 'hamstrings',
  'lower-back': 'lower-back',
  neck: 'neck',
  quadriceps: 'quadriceps',
  trapezius: 'traps',
  triceps: 'triceps',
  'upper-back': 'lats',
}

export const bodySlugToMuscle = (slug: string | undefined): string | null => (slug && BODY_SLUG_TO_MUSCLE[slug]) || null

