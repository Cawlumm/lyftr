import { EQUIPMENT_OPTIONS } from '../workouts/exerciseOptions'
import type { ObjectKey } from '../ui/objects'
import type { ParseKeys } from 'i18next'

// What the questions offer to pick from. `labelKey` and `detailKey` name an option's words in
// en.json/es.json. `objectKey` names the object, a rendered picture (ui/objects).
// Imported by onboarding and by sign-up, which loads the first pictures ahead; never by the app entry.

export type Goal = 'build_muscle' | 'get_stronger' | 'lose_weight' | 'stay_consistent'
export type WeightUnit = 'lbs' | 'kg'
export type Experience = 'new' | 'some' | 'experienced'

export interface ChoiceOption<T extends string> {
  value: T
  objectKey: ObjectKey
  labelKey: ParseKeys
  detailKey: ParseKeys
}

export const GOAL_OPTIONS: readonly ChoiceOption<Goal>[] = [
  { value: 'build_muscle', objectKey: 'barbell', labelKey: 'onboarding.goal.options.build_muscle.label', detailKey: 'onboarding.goal.options.build_muscle.detail' },
  { value: 'get_stronger', objectKey: 'plates', labelKey: 'onboarding.goal.options.get_stronger.label', detailKey: 'onboarding.goal.options.get_stronger.detail' },
  { value: 'lose_weight', objectKey: 'shoe', labelKey: 'onboarding.goal.options.lose_weight.label', detailKey: 'onboarding.goal.options.lose_weight.detail' },
  { value: 'stay_consistent', objectKey: 'calendar-check', labelKey: 'onboarding.goal.options.stay_consistent.label', detailKey: 'onboarding.goal.options.stay_consistent.detail' },
]

// One bar getting heavier.
export const EXPERIENCE_OPTIONS: readonly ChoiceOption<Experience>[] = [
  { value: 'new', objectKey: 'barbell-empty', labelKey: 'onboarding.training.experience.new.label', detailKey: 'onboarding.training.experience.new.detail' },
  { value: 'some', objectKey: 'barbell-light', labelKey: 'onboarding.training.experience.some.label', detailKey: 'onboarding.training.experience.some.detail' },
  { value: 'experienced', objectKey: 'barbell', labelKey: 'onboarding.training.experience.experienced.label', detailKey: 'onboarding.training.experience.experienced.detail' },
]

// Days per week offered. The server takes 1 to 7; the question offers the usual range.
export const DAYS_OPTIONS = [2, 3, 4, 5, 6] as const
export type Days = (typeof DAYS_OPTIONS)[number]

// Equipment rows: the custom-exercise list, each with the object that stands for it. A value added
// to that list without an object here falls back to the dumbbell.
const EQUIPMENT_OBJECT: Record<string, { objectKey: ObjectKey }> = {
  'body-only': { objectKey: 'bodyweight' },
  barbell: { objectKey: 'barbell' },
  dumbbell: { objectKey: 'dumbbell' },
  machine: { objectKey: 'bench' },
  cable: { objectKey: 'cable' },
  kettlebells: { objectKey: 'kettlebell' },
  bands: { objectKey: 'bands' },
  'medicine-ball': { objectKey: 'medicine-ball' },
  'e-z-curl-bar': { objectKey: 'ez-bar' },
  'exercise-ball': { objectKey: 'exercise-ball' },
  'foam-roll': { objectKey: 'bodyweight' },
  other: { objectKey: 'gym-bag' },
}
const EQUIPMENT_FALLBACK = { objectKey: 'dumbbell' } as const

// The object for a catalog exercise. The catalog's "none" is the same thing as body-only.
export function objectForEquipment(equipment: string | null | undefined): ObjectKey {
  if (!equipment || equipment === 'none') return EQUIPMENT_OBJECT['body-only'].objectKey
  return (EQUIPMENT_OBJECT[equipment] ?? EQUIPMENT_FALLBACK).objectKey
}

// Offered: what a plan can use. No plan is built from a foam roller or "Other", so asking would
// promise something; one an account saved before is left out when it answers here again.
const NEVER_IN_A_PLAN: readonly string[] = ['foam-roll', 'other']

export const EQUIPMENT_CHOICES = EQUIPMENT_OPTIONS.filter((o) => !NEVER_IN_A_PLAN.includes(o.value)).map((o) => ({
  value: o.value as string,
  labelKey: o.labelKey,
  ...(EQUIPMENT_OBJECT[o.value] ?? EQUIPMENT_FALLBACK),
}))
