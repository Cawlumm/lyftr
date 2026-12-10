import {
  BicepsFlexed, Cable, CircleDot, Cog, Cylinder, Dumbbell, Ellipsis, HeartPulse, Medal, PersonStanding, Repeat, Route, Spline,
  StretchHorizontal, Timer, Trophy, Volleyball, Waves, Weight, Zap,
} from '../ui/icons'
import type { LucideIcon } from '../ui/icons'
import { CUSTOM_EXERCISE_CATEGORIES, CUSTOM_EXERCISE_EQUIPMENT, CUSTOM_EXERCISE_MUSCLES, type TrackingType, type Translate } from '@lyftr/shared'
import { muscleChipLabel, titleCase } from '../../utils/exerciseUtils'

// What the custom-exercise form offers. Adding an option is one line here (plus its label in the
// locale files); exerciseOptions.test.ts holds these to the slug lists the server validates against.

export const EQUIPMENT_OPTIONS = [
  { value: 'body-only', icon: PersonStanding, labelKey: 'exercises.equipment.body-only' },
  { value: 'barbell', icon: Dumbbell, labelKey: 'exercises.equipment.barbell' },
  { value: 'dumbbell', icon: BicepsFlexed, labelKey: 'exercises.equipment.dumbbell' },
  { value: 'machine', icon: Cog, labelKey: 'exercises.equipment.machine' },
  { value: 'cable', icon: Cable, labelKey: 'exercises.equipment.cable' },
  { value: 'kettlebells', icon: Weight, labelKey: 'exercises.equipment.kettlebells' },
  { value: 'bands', icon: Spline, labelKey: 'exercises.equipment.bands' },
  { value: 'medicine-ball', icon: Volleyball, labelKey: 'exercises.equipment.medicine-ball' },
  { value: 'e-z-curl-bar', icon: Waves, labelKey: 'exercises.equipment.e-z-curl-bar' },
  { value: 'exercise-ball', icon: CircleDot, labelKey: 'exercises.equipment.exercise-ball' },
  { value: 'foam-roll', icon: Cylinder, labelKey: 'exercises.equipment.foam-roll' },
  { value: 'other', icon: Ellipsis, labelKey: 'exercises.equipment.other' },
] as const satisfies readonly { value: string; icon: LucideIcon; labelKey: string }[]

export const CATEGORY_OPTIONS = [
  { value: 'strength', icon: Dumbbell, labelKey: 'exercises.category.strength' },
  { value: 'stretching', icon: StretchHorizontal, labelKey: 'exercises.category.stretching' },
  { value: 'plyometrics', icon: Zap, labelKey: 'exercises.category.plyometrics' },
  { value: 'strongman', icon: Weight, labelKey: 'exercises.category.strongman' },
  { value: 'powerlifting', icon: Trophy, labelKey: 'exercises.category.powerlifting' },
  { value: 'cardio', icon: HeartPulse, labelKey: 'exercises.category.cardio' },
  { value: 'olympic-weightlifting', icon: Medal, labelKey: 'exercises.category.olympic-weightlifting' },
] as const satisfies readonly { value: string; icon: LucideIcon; labelKey: string }[]

// Muscles, grouped by body region (the Body map's list view headings). Every muscle is in exactly one.
export const MUSCLE_GROUPS = [
  { key: 'chestShoulders', labelKey: 'exercises.custom.form.group.chestShoulders', muscles: ['chest', 'shoulders', 'traps', 'neck'] },
  { key: 'arms', labelKey: 'exercises.custom.form.group.arms', muscles: ['biceps', 'triceps', 'forearms'] },
  { key: 'back', labelKey: 'exercises.custom.form.group.back', muscles: ['lats', 'middle-back', 'lower-back'] },
  { key: 'core', labelKey: 'exercises.custom.form.group.core', muscles: ['abdominals'] },
  { key: 'legs', labelKey: 'exercises.custom.form.group.legs', muscles: ['glutes', 'quadriceps', 'hamstrings', 'calves', 'adductors', 'abductors'] },
] as const

export const MUSCLE_VALUES: readonly string[] = MUSCLE_GROUPS.flatMap((g) => g.muscles)

// How an exercise's sets are logged. The slugs are the shared TRACKING_TYPES; the form and the
// override sheet read this list, nothing else lists them.
export const TRACKING_TYPE_OPTIONS = [
  { value: 'weight_reps', icon: Dumbbell, labelKey: 'exercises.tracking.option.weight_reps' },
  { value: 'reps', icon: Repeat, labelKey: 'exercises.tracking.option.reps' },
  { value: 'time', icon: Timer, labelKey: 'exercises.tracking.option.time' },
  { value: 'distance_time', icon: Route, labelKey: 'exercises.tracking.option.distance_time' },
  { value: 'time_weight', icon: Weight, labelKey: 'exercises.tracking.option.time_weight' },
] as const satisfies readonly { value: TrackingType; icon: LucideIcon; labelKey: string }[]

export const DEFAULT_EQUIPMENT = 'body-only'
export const DEFAULT_CATEGORY = 'strength'

// What a form starts from. A row saved before the options were narrowed to what the catalog uses
// may hold a slug the server now refuses, and an import's guess may too: such a value is dropped
// (a muscle is asked for again) or falls back to the default.
const offered = (list: readonly string[], v: string | undefined) => (v && list.includes(v) ? v : undefined)
export const startMuscle = (v: string | undefined) => offered(CUSTOM_EXERCISE_MUSCLES, v) ?? null
export const startEquipment = (v: string | undefined) => offered(CUSTOM_EXERCISE_EQUIPMENT, v) ?? DEFAULT_EQUIPMENT
export const startCategory = (v: string | undefined) => offered(CUSTOM_EXERCISE_CATEGORIES, v) ?? DEFAULT_CATEGORY

// The body map picker's list view: the muscles by region, labelled.
export const muscleGroupsFor = (t: Translate) =>
  MUSCLE_GROUPS.map((g) => ({ key: g.key, label: t(g.labelKey), muscles: g.muscles.map((m) => ({ value: m, label: muscleChipLabel(m) })) }))

// The `IconTileGroup` options for equipment and category.
export const equipmentTiles = (t: Translate) => EQUIPMENT_OPTIONS.map((o) => ({ value: o.value, icon: o.icon, label: t(o.labelKey) }))
export const categoryTiles = (t: Translate) => CATEGORY_OPTIONS.map((o) => ({ value: o.value, icon: o.icon, label: titleCase(t(o.labelKey)) }))
