import { categoryLabel, equipmentLabel, muscleChipLabel, muscleLabel, resolveMuscleSlugs, titleCase } from '@lyftr/shared'

export { categoryLabel, equipmentLabel, muscleChipLabel, muscleLabel, titleCase }

// What a person may call a muscle, as the parts of the drawn body (the catalogue's own names).
const MUSCLE_TO_PARTS: Record<string, string[]> = {
  chest: ['chest'],
  back: ['lats', 'lower-back'],
  'upper back': ['lats'],
  'middle back': ['middle-back'],
  'middle-back': ['middle-back'],
  'lower back': ['lower-back'],
  'lower-back': ['lower-back'],
  lats: ['lats'],
  shoulders: ['shoulders'],
  deltoids: ['shoulders'],
  'anterior deltoid': ['shoulders'],
  'front deltoid': ['shoulders'],
  'posterior deltoid': ['shoulders'],
  'rear deltoid': ['shoulders'],
  biceps: ['biceps'],
  triceps: ['triceps'],
  forearms: ['forearms'],
  forearm: ['forearms'],
  traps: ['traps'],
  trapezius: ['traps'],
  neck: ['neck'],
  rhomboids: ['middle-back'],
  legs: ['quadriceps', 'hamstrings', 'calves', 'glutes'],
  quadriceps: ['quadriceps'],
  hamstrings: ['hamstrings'],
  hamstring: ['hamstrings'],
  glutes: ['glutes'],
  gluteal: ['glutes'],
  calves: ['calves'],
  adductors: ['adductors'],
  abductors: ['abductors'],
  'hip flexors': ['adductors'],
  abdominals: ['abdominals'],
  abs: ['abdominals'],
  core: ['abdominals'],
  obliques: ['abdominals'],
  'serratus anterior': ['abdominals'],
  'spinal erectors': ['lower-back'],
  erectors: ['lower-back'],
}

export const muscleParts = (m: string): string[] => resolveMuscleSlugs(m, MUSCLE_TO_PARTS)
