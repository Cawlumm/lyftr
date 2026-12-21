import { EQUIPMENT_OPTIONS } from '../workouts/exerciseOptions'
import type { Hue } from '../ui/objects/hues'
import type { ObjectKey } from '../ui/objects'
import type { ParseKeys } from 'i18next'

// its words in en.json/es.json. `objectKey` names the clay object (ui/objects, a rendered picture
// the screen draws); `hue` is the row's wash. This module is imported
// by the onboarding screens only, never the app entry.

export type Goal = 'build_muscle' | 'get_stronger' | 'lose_weight' | 'stay_consistent'
export type WeightUnit = 'lbs' | 'kg'
export type Experience = 'new' | 'some' | 'experienced'

export interface ChoiceOption<T extends string> {
  value: T
  objectKey: ObjectKey
  hue: Hue
  labelKey: ParseKeys
  detailKey: ParseKeys
}

export const GOAL_OPTIONS: readonly ChoiceOption<Goal>[] = [
  { value: 'build_muscle', objectKey: 'barbell', hue: 'peach', labelKey: 'onboarding.goal.options.build_muscle.label', detailKey: 'onboarding.goal.options.build_muscle.detail' },
  { value: 'get_stronger', objectKey: 'dumbbell-heavy', hue: 'sky', labelKey: 'onboarding.goal.options.get_stronger.label', detailKey: 'onboarding.goal.options.get_stronger.detail' },
  { value: 'lose_weight', objectKey: 'tape-measure', hue: 'mint', labelKey: 'onboarding.goal.options.lose_weight.label', detailKey: 'onboarding.goal.options.lose_weight.detail' },
  { value: 'stay_consistent', objectKey: 'calendar-check', hue: 'butter', labelKey: 'onboarding.goal.options.stay_consistent.label', detailKey: 'onboarding.goal.options.stay_consistent.detail' },
]

export const EXPERIENCE_OPTIONS: readonly ChoiceOption<Experience>[] = [
  { value: 'new', objectKey: 'bodyweight', hue: 'mint', labelKey: 'onboarding.training.experience.new.label', detailKey: 'onboarding.training.experience.new.detail' },
  { value: 'some', objectKey: 'dumbbell', hue: 'peach', labelKey: 'onboarding.training.experience.some.label', detailKey: 'onboarding.training.experience.some.detail' },
  { value: 'experienced', objectKey: 'barbell', hue: 'sky', labelKey: 'onboarding.training.experience.experienced.label', detailKey: 'onboarding.training.experience.experienced.detail' },
]

// The CTA's words follow the goal picked: a key per goal, and one while none is.
export const GOAL_CTA_KEYS: Record<Goal, ParseKeys> = {
  build_muscle: 'onboarding.goal.cta.build_muscle',
  get_stronger: 'onboarding.goal.cta.get_stronger',
  lose_weight: 'onboarding.goal.cta.lose_weight',
  stay_consistent: 'onboarding.goal.cta.stay_consistent',
}
export const GOAL_CTA_NONE_KEY: ParseKeys = 'onboarding.goal.cta.choose'

// Days per week offered as chips. The server takes 1 to 7; the question offers the usual range.
export const DAYS_OPTIONS = [2, 3, 4, 5, 6] as const
export type Days = (typeof DAYS_OPTIONS)[number]

// Equipment rows: the custom-exercise list, each with the object that stands for it. A value added
// to that list without an object here falls back to the dumbbell.
const EQUIPMENT_OBJECT: Record<string, { objectKey: ObjectKey; hue: Hue }> = {
  'body-only': { objectKey: 'bodyweight', hue: 'mint' },
  barbell: { objectKey: 'barbell', hue: 'peach' },
  dumbbell: { objectKey: 'dumbbell', hue: 'sky' },
  machine: { objectKey: 'bench', hue: 'butter' },
  cable: { objectKey: 'cable', hue: 'sky' },
  kettlebells: { objectKey: 'kettlebell', hue: 'peach' },
  bands: { objectKey: 'bands', hue: 'mint' },
  'medicine-ball': { objectKey: 'medicine-ball', hue: 'butter' },
  'e-z-curl-bar': { objectKey: 'ez-bar', hue: 'mint' },
  'exercise-ball': { objectKey: 'exercise-ball', hue: 'peach' },
  'foam-roll': { objectKey: 'foam-roll', hue: 'sky' },
  other: { objectKey: 'other', hue: 'butter' },
}
const EQUIPMENT_FALLBACK = { objectKey: 'dumbbell', hue: 'butter' } as const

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
