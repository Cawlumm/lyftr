import type { ParseKeys } from 'i18next'
import type { ChoiceOption } from './options'

// Where someone trains, and the equipment that stands for. The server only knows the equipment
// list, so this file is the one place a preset becomes one, and a saved list becomes a preset again.
export type Place = 'gym' | 'dumbbells' | 'none' | 'custom'
export type PresetPlace = Exclude<Place, 'custom'>

// Every preset includes body-only: it needs nothing, and it is what tells "no equipment" (picked)
// apart from an empty list (never asked).
export const PLACE_EQUIPMENT: Record<PresetPlace, readonly string[]> = {
  gym: ['body-only', 'barbell', 'dumbbell', 'machine', 'cable'],
  dumbbells: ['body-only', 'dumbbell'],
  none: ['body-only'],
}

export const PLACE_OPTIONS: readonly ChoiceOption<Place>[] = [
  { value: 'gym', objectKey: 'cable', hue: 'sky', labelKey: 'onboarding.where.options.gym.label', detailKey: 'onboarding.where.options.gym.detail' },
  { value: 'dumbbells', objectKey: 'dumbbell', hue: 'peach', labelKey: 'onboarding.where.options.dumbbells.label', detailKey: 'onboarding.where.options.dumbbells.detail' },
  { value: 'none', objectKey: 'bodyweight', hue: 'mint', labelKey: 'onboarding.where.options.none.label', detailKey: 'onboarding.where.options.none.detail' },
  { value: 'custom', objectKey: 'other', hue: 'butter', labelKey: 'onboarding.where.options.custom.label', detailKey: 'onboarding.where.options.custom.detail' },
]

// The button says what is still missing, then what it does.
export const WHERE_CTA_KEYS = {
  none: 'onboarding.where.cta.choose',
  custom: 'onboarding.where.cta.custom',
  build: 'onboarding.where.cta.build',
  listEmpty: 'onboarding.equipment.choose',
} as const satisfies Record<string, ParseKeys>

const PRESETS = Object.keys(PLACE_EQUIPMENT) as PresetPlace[]

// The place a saved equipment list reads as: the preset with exactly these pieces, "Let me choose"
// for any other list, nothing for an empty one.
export function placeOf(equipment: readonly string[] | null | undefined): Place | null {
  const have = new Set(equipment ?? [])
  if (have.size === 0) return null
  return PRESETS.find((p) => PLACE_EQUIPMENT[p].length === have.size && PLACE_EQUIPMENT[p].every((e) => have.has(e))) ?? 'custom'
}
