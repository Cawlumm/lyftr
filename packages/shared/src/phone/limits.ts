// What the server refuses, so the phone never holds what a server would turn away later: the
// validate tags of backend/models and the checks its handlers make, in their order. A function a
// document kind, each answering null for accepted. The answers both must give are in
// cases/limits.json: change a rule there first.
//
// Types are not checked here: the caller hands over the types of types.ts, whole numbers where the
// server has them.

import './marker'
import type * as types from '../types'
import { addDays } from '../utils/dateUtils'
import taxonomy from '../utils/customExerciseTaxonomy.json'
import { TRACKING_TYPES } from '../utils/trackingType'
import { bytes, equalFold, hasControl, runes, trimSpace } from './goText'

export interface Refusal { status: number; code: string; params?: Record<string, string | number> }

type Body = Record<string, any>
type Check = (body: Body) => boolean

const refuse = (status: number, code: string, params?: Refusal['params']): Refusal => ({ status, code, ...(params && { params }) })
const INVALID = refuse(422, 'VALIDATION_FAILED')

const given = (v: unknown) => v !== undefined && v !== null
/** A number inside the range; one not sent is not judged. */
const within = (low: number, high = Infinity) => (v: unknown) => !given(v) || ((v as number) >= low && (v as number) <= high)
/** The same for a field the server reads as 0 when it is not sent. */
const zeroWithin = (low: number, high = Infinity) => (v: unknown) => within(low, high)(v ?? 0)
/** One of the words, or nothing: not sent or "". */
const wordOrNone = (...words: string[]) => (v: unknown) => !v || words.includes(v as string)
const list = (v: unknown): Body[] => (v as Body[] | undefined) ?? []
const text = (v: unknown): string => (v as string | undefined) ?? ''

const holds = (rules: Record<string, (v: unknown) => boolean>): Check => (body) =>
  Object.entries(rules).every(([key, ok]) => ok(body[key]))

const MAX_WORKOUT_SETS = 500
const MAX_PROGRAM_ROWS = 2000
const listCap = (v: unknown) => list(v).length <= 500

const group = within(1, 999)
const CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const clientId = (v: unknown): Refusal | null => (!v || CLIENT_ID.test(v as string) ? null : refuse(422, 'INVALID_CLIENT_ID'))
const loggedOn = (v: unknown): Refusal | null =>
  !v || (/^\d{4}-\d{2}-\d{2}$/.test(v as string) && addDays(v as string, 0) === v) ? null : refuse(400, 'INVALID_LOGGED_ON')
const unknownExercise = (ids: number[], known?: ReadonlySet<number>): Refusal | null =>
  known && ids.some((id) => !known.has(id)) ? refuse(400, 'UNKNOWN_EXERCISES') : null

/** Each label's rows stand together. */
const contiguous = (rows: Body[]): boolean => {
  const labels = rows.map((r) => r.superset_group ?? null)
  const runs = labels.filter((g, i) => g !== null && g !== labels[i - 1])
  return new Set(runs).size === runs.length
}

const loggedSet = holds({ duration: zeroWithin(0, 86400), distance: zeroWithin(0, 1_000_000), rpe: zeroWithin(0, 10) })

/**
 * POST and PUT workouts. `known` are the exercises there are; `update` for a PUT, which reads no
 * client id.
 */
export function workoutRefusal(
  req: Body, { known, update }: { known?: ReadonlySet<number>; update?: boolean } = {},
): Refusal | null {
  const blocks = list(req.exercises)
  const ok = !!req.name && listCap(req.exercises)
    && blocks.every((b) => !!b.exercise_id && group(b.superset_group) && listCap(b.sets) && list(b.sets).every(loggedSet))
    && contiguous(blocks)
    && blocks.reduce((n, b) => n + list(b.sets).length, 0) <= MAX_WORKOUT_SETS
  if (!ok) return INVALID
  return (update ? null : clientId(req.client_id)) ?? unknownExercise(blocks.map((b) => b.exercise_id), known)
}

const workoutInfo = holds({ duration: within(0, 604800), tz_offset_minutes: within(-1080, 1080) })

/** PATCH workouts/:id. */
export function workoutInfoRefusal(req: Body): Refusal | null {
  if (!workoutInfo(req)) return INVALID
  if (given(req.name) && !trimSpace(text(req.name))) return refuse(422, 'REQUIRED', { field: 'name' })
  // A time sent as Go's zero is no time.
  return req.started_at?.startsWith('0001-01-01T00:00:00') ? INVALID : null
}

const setValues = {
  reps: within(0, 10000), weight: within(0, 1_000_000), duration: within(0, 86400),
  distance: within(0, 1_000_000), rpe: within(0, 10),
}

/** PATCH workouts/:id/sets/:setId. */
export const workoutSetRefusal = (req: Body): Refusal | null => (holds(setValues)(req) ? null : INVALID)

/** POST workouts/:id/exercises/:exId/sets. `sets` is how many the workout has already. */
export function addedSetRefusal(req: Body, sets = 0): Refusal | null {
  if (!holds({ ...setValues, set_number: within(0) })(req)) return INVALID
  return clientId(req.client_id)
    ?? (sets >= MAX_WORKOUT_SETS ? refuse(422, 'TOO_MANY_WORKOUT_SETS', { max: MAX_WORKOUT_SETS }) : null)
}

const plannedSet = holds({ target_duration: zeroWithin(0, 86400), target_distance: zeroWithin(0, 1_000_000) })

/** POST and PUT programs. */
export function programRefusal(req: Body, known?: ReadonlySet<number>): Refusal | null {
  const days = list(req.days)
  const blocks = days.flatMap((d) => list(d.exercises))
  const rows = days.length + blocks.length + blocks.reduce((n, b) => n + list(b.sets).length, 0)
  const ok = !!req.name && listCap(req.days)
    && days.every((d) => listCap(d.exercises) && (d.is_rest_day || contiguous(list(d.exercises))))
    && blocks.every((b) => !!b.exercise_id && group(b.superset_group) && listCap(b.sets) && list(b.sets).every(plannedSet))
    && rows <= MAX_PROGRAM_ROWS
  if (!ok) return INVALID
  return unknownExercise(days.filter((d) => !d.is_rest_day).flatMap((d) => list(d.exercises)).map((b) => b.exercise_id), known)
}

/** POST and PUT weight; `update` for a PUT, which reads no client id. */
export function weightRefusal(req: Body, update = false): Refusal | null {
  if (!(req.weight > 0 && req.weight <= 2000)) return INVALID
  return (update ? null : clientId(req.client_id)) ?? loggedOn(req.logged_on)
}

const nutrients = {
  calories: zeroWithin(0), protein: zeroWithin(0), carbs: zeroWithin(0), fat: zeroWithin(0), fiber: zeroWithin(0),
  serving_quantity: zeroWithin(0), serving_unit: wordOrNone('g', 'ml'),
}

// Lengths are bytes, checked in the order the form lists them.
const TEXTS = [
  ['name', 200, 'FOOD_NAME_TOO_LONG'],
  ['brand', 200, 'FOOD_BRAND_TOO_LONG'],
  ['serving_size', 100, 'SERVING_SIZE_TOO_LONG'],
  ['barcode', 50, 'BARCODE_TOO_LONG'],
  ['image_url', 500, 'IMAGE_URL_TOO_LONG'],
] as const

// The name and brand are trimmed before anything is judged.
const trimmedFood = (req: Body): Body => ({ ...req, name: trimSpace(req.name ?? ''), brand: trimSpace(req.brand ?? '') })

const textRefusal = (food: Body, texts: readonly (typeof TEXTS)[number][]): Refusal | null => {
  const long = texts.find(([key, max]) => bytes(food[key] ?? '') > max)
  return long ? refuse(400, long[2], { max: long[1] }) : null
}

/** POST and PUT food; `update` for a PUT, which reads no client id. */
export function foodRefusal(req: Body, update = false): Refusal | null {
  const food = trimmedFood(req)
  const ok = !!food.name && ['breakfast', 'lunch', 'dinner', 'snacks'].includes(food.meal)
    && holds({ ...nutrients, servings: zeroWithin(0, 100), tz_offset_minutes: within(-1080, 1080) })(food)
  if (!ok) return INVALID
  return textRefusal(food, TEXTS) ?? (update ? null : clientId(food.client_id)) ?? loggedOn(food.logged_on)
}

/** POST food/saved. It keeps no picture, so its address is not judged. */
export function savedFoodRefusal(req: Body): Refusal | null {
  const food = trimmedFood(req)
  if (!food.name || !holds(nutrients)(food)) return INVALID
  return textRefusal(food, TEXTS.slice(0, 4))
}

const lower = (s: unknown) => trimSpace((s as string | undefined) ?? '').toLowerCase()

/** The body as the server stores it (NormalizeCustom). */
export function normaliseCustomExercise(req: types.CustomExerciseInput) {
  const muscle = lower(req.muscle_group)
  // Instructions win over the description, even empty; without them its lines are the steps.
  const steps = (req.instructions ?? (req.description ?? '').split(/[\r\n]/))
    .map((s) => trimSpace(s.replace(/\t/g, ' ')))
    .filter(Boolean)
  return {
    ...req,
    name: trimSpace((req.name ?? '').replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, '').replace(/\t/g, ' ')),
    muscle_group: muscle,
    equipment: lower(req.equipment) || 'body-only',
    category: lower(req.category) || 'strength',
    tracking_type: lower(req.tracking_type),
    secondary_muscles: [...new Set((req.secondary_muscles ?? []).map(lower))].filter((m) => m && m !== muscle),
    instructions: steps,
    description: steps.join('\n'),
  }
}

const MAX_STEPS = 30
const MAX_STEP = 300
const MAX_STEPS_TEXT = 2000
const MAX_CUSTOM = 500

/**
 * POST and PUT exercises. `others` are the names of the person's other own exercises that are not
 * archived; `update` for a PUT, which reads no client id and cannot pass the cap.
 */
export function customExerciseRefusal(
  input: types.CustomExerciseInput, { others = [], update }: { others?: readonly string[]; update?: boolean } = {},
): Refusal | null {
  const req = normaliseCustomExercise(input)
  const { instructions: steps } = req
  if (steps.length > MAX_STEPS) return refuse(422, 'INSTRUCTIONS_TOO_MANY', { max: MAX_STEPS })
  if (steps.some(hasControl)) return refuse(422, 'INSTRUCTION_CONTROL_CHARS')
  if (steps.some((s) => runes(s) > MAX_STEP)) return refuse(422, 'INSTRUCTION_TOO_LONG', { max: MAX_STEP })
  if (runes(req.description) > MAX_STEPS_TEXT) return refuse(422, 'INSTRUCTIONS_TEXT_TOO_LONG', { max: MAX_STEPS_TEXT })
  // The server caps the secondary muscles as they stand after repeats are dropped.
  if (!req.name || runes(req.name) > 100 || !req.muscle_group || req.secondary_muscles.length > 10) return INVALID
  if (hasControl(req.name)) return refuse(400, 'DISPLAY_NAME_CONTROL_CHARS')
  const badId = update ? null : clientId(input.client_id)
  if (badId) return badId
  const unknown = ([
    ['muscle_group', taxonomy.muscles.includes(req.muscle_group)],
    ['equipment', taxonomy.equipment.includes(req.equipment)],
    ['category', taxonomy.categories.includes(req.category)],
    ['secondary_muscles', req.secondary_muscles.every((m) => taxonomy.muscles.includes(m))],
    ['tracking_type', !req.tracking_type || (TRACKING_TYPES as string[]).includes(req.tracking_type)],
  ] as const).find(([, ok]) => !ok)
  if (unknown) return refuse(422, 'INVALID_TAXONOMY', { field: unknown[0] })
  if (!update && others.length >= MAX_CUSTOM) return refuse(409, 'CUSTOM_EXERCISE_LIMIT', { limit: MAX_CUSTOM })
  return others.some((n) => equalFold(n, req.name)) ? refuse(409, 'EXERCISE_NAME_TAKEN', { name: req.name }) : null
}

const plates = (v: unknown) => {
  const set = v as types.PlateSet | null | undefined
  return !set || (zeroWithin(0, 200)(set.bar) && list(set.sizes).length <= 20 && (set.sizes ?? []).every((s) => s > 0 && s <= 200))
}

const settings = holds({
  weight_unit: (v) => !given(v) || v === 'lbs' || v === 'kg',
  calorie_target: within(0), protein_target: within(0), carb_target: within(0), fat_target: within(0),
  goal: wordOrNone('build_muscle', 'get_stronger', 'lose_weight', 'stay_consistent'),
  experience: wordOrNone('new', 'some', 'experienced'),
  days_per_week: within(0, 7),
  plates_lbs: plates,
  plates_kg: plates,
})

const zoneExists = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

/** PUT settings. */
export function settingsRefusal(req: Body): Refusal | null {
  let name: string | undefined
  if (given(req.display_name)) {
    name = trimSpace(text(req.display_name))
    if (hasControl(name)) return refuse(400, 'DISPLAY_NAME_CONTROL_CHARS')
  }
  if (!settings(req) || (name !== undefined && runes(name) > 60)) return refuse(400, 'INVALID_FIELDS')
  if (given(req.equipment)) {
    const equipment = list(req.equipment) as unknown as string[]
    const known = equipment.every((e) => taxonomy.equipment.includes(e)) && new Set(equipment).size === equipment.length
    if (!known) return refuse(422, 'INVALID_TAXONOMY', { field: 'equipment' })
  }
  if (given(req.timezone)) {
    if (!req.timezone) return refuse(400, 'TIMEZONE_EMPTY')
    if (!zoneExists(text(req.timezone))) return refuse(400, 'UNKNOWN_TIMEZONE', { timezone: text(req.timezone) })
  }
  return null
}
