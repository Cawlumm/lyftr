// What the server refuses, so the phone never holds what a server would turn away later: the
// validate tags of backend/models and the checks its handlers make, in their order. A function a
// document kind, each answering null for accepted. The answers both must give are in
// cases/limits.json: change a rule there first.
//
// Numbers and times are checked as the server's decoder reads them; other types are the caller's, as
// types.ts has them.

import './marker'
import type * as types from '../types'
import { addDays } from '../utils/dateUtils'
import taxonomy from '../utils/customExerciseTaxonomy.json'
import { MAX_DISTANCE_METERS } from '../utils/distance'
import { MAX_DURATION_SECONDS } from '../utils/duration'
import {
  MAX_CUSTOM_EXERCISES, MAX_SECONDARY_MUSCLES, MAX_STEPS, MAX_STEPS_TEXT, MAX_STEP_LENGTH,
} from '../utils/exerciseUtils'
import { MAX_SERVINGS } from '../utils/food'
import { MAX_DISPLAY_NAME_LEN } from '../utils/profile'
import { supersetsContiguous } from '../utils/supersets'
import { TRACKING_TYPES } from '../utils/trackingType'
import { MAX_WEIGHT_LBS } from '../utils/weight'
import { bytes, equalFold, hasControl, runes, trimSpace } from './goText'

export interface Violation { code: string; params?: Record<string, string | number> }
export interface Refusal {
  status: number
  code: string
  /** For a broken field rule, `violations`: what the client words the refusal from. */
  params?: Record<string, unknown>
}

type Body = Record<string, any>
/** One tag of a field's validate list: what it says of a value that breaks it. */
type Tag = (value: any, field: string) => Violation | undefined

const refuse = (status: number, code: string, params?: Refusal['params']): Refusal => ({ status, code, ...(params && { params }) })

const given = (v: unknown) => v !== undefined && v !== null
const list = (v: unknown): Body[] => (v as Body[] | undefined) ?? []
const text = (v: unknown): string => (v as string | undefined) ?? ''

const broke = (code: string, params?: Violation['params']): Violation => ({ code, ...(params && { params }) })
const required: Tag = (v, field) => (v ? undefined : broke('REQUIRED', { field }))
const gte = (min: number): Tag => (v, field) => (v >= min ? undefined : broke('BELOW_MINIMUM', { field, min }))
const gt = (min: number): Tag => (v, field) => (v > min ? undefined : broke('NOT_ABOVE_MINIMUM', { field, min }))
const lte = (max: number): Tag => (v, field) => (v <= max ? undefined : broke('ABOVE_MAXIMUM', { field, max }))
const oneOf = (...words: string[]): Tag => (v, field) =>
  words.includes(v) ? undefined : broke('NOT_AN_OPTION', { field, options: words.join(', ') })
const maxItems = (max: number): Tag => (v, field) => (list(v).length <= max ? undefined : broke('TOO_MANY_ITEMS', { field, max }))
const maxText = (max: number): Tag => (v, field) => (runes(v) <= max ? undefined : broke('TOO_LONG', { field, max }))

/** A field and its tags. As the server's validator, a field stops at its first broken tag. */
type Field = (body: Body) => Violation[]
const judged = (name: string, value: unknown, tags: Tag[]): Violation[] => {
  for (const tag of tags) {
    const found = tag(value, name)
    if (found) return [found]
  }
  return []
}
/** Read by the server as its zero when it is not sent, and judged all the same. */
const number = (name: string, ...tags: Tag[]): Field => (b) => judged(name, b[name] ?? 0, tags)
const word = (name: string, ...tags: Tag[]): Field => (b) => judged(name, b[name] ?? '', tags)
/** A pointer with omitempty: judged only when sent. */
const sent = (name: string, ...tags: Tag[]): Field => (b) => (given(b[name]) ? judged(name, b[name], tags) : [])
/** A list with a cap, whose rows are judged only when it is within it (max, then dive). */
const rows = (name: string, max: number, row: (item: Body) => Violation[]): Field => (b) => {
  const over = judged(name, b[name], [maxItems(max)])
  return over.length ? over : list(b[name]).flatMap(row)
}
/** Every field, in the order the server declares them. */
const all = (...fields: Field[]) => (body: Body): Violation[] => fields.flatMap((f) => f(body))

const invalid = (violations: Violation[], status = 422, code = 'VALIDATION_FAILED'): Refusal | null =>
  violations.length ? refuse(status, code, { violations }) : null

// models.MaxWorkoutSets and MaxProgramRows, and the per-list max in their tags.
export const MAX_WORKOUT_SETS = 500
export const MAX_PROGRAM_ROWS = 2000
const MAX_LIST = 500
/** How many exercises one request may add to a day. */
const MAX_ADDED = 100

const CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const clientId = (v: unknown): Refusal | null => (!v || CLIENT_ID.test(v as string) ? null : refuse(422, 'INVALID_CLIENT_ID'))
/** A calendar day, YYYY-MM-DD, that there is. */
export const isDay = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v
const loggedOn = (v: unknown): Refusal | null => (!v || isDay(v as string) ? null : refuse(400, 'INVALID_LOGGED_ON'))
const unknownExercise = (ids: number[], known?: ReadonlySet<number>): Refusal | null =>
  known && ids.some((id) => !known.has(id)) ? refuse(400, 'UNKNOWN_EXERCISES') : null

// The server cannot decode a body whose values are of another type, and says so before any rule is
// asked: a number that is none (a whole one with a fraction too), a time without a zone.
type Shape = 'whole' | 'number' | 'instant' | { each: Shape } | { [field: string]: Shape }

const INSTANT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/

function unread(value: unknown, shape: Shape, field = ''): Refusal | null {
  if (!given(value)) return null
  if (shape === 'instant') {
    const day = typeof value === 'string' ? INSTANT.exec(value)?.[1] : undefined
    // Go's zero time is a time; a year under 100 is one addDays reads as this century's.
    return day && (day === '0001-01-01' || isDay(day)) ? null : refuse(400, 'BODY_UNREADABLE')
  }
  if (shape === 'whole' || shape === 'number') {
    const ok = typeof value === 'number' && (shape === 'whole' ? Number.isInteger(value) : Number.isFinite(value))
    return ok ? null : refuse(400, 'NOT_A_NUMBER', { field })
  }
  const inside: [unknown, Shape, string][] = 'each' in shape
    ? (Array.isArray(value) ? value : []).map((item) => [item, shape.each as Shape, field])
    : Object.entries(shape).map(([key, s]) => [(value as Body)[key], s as Shape, field ? `${field}.${key}` : key])
  for (const [item, s, path] of inside) {
    const found = unread(item, s, path)
    if (found) return found
  }
  return null
}

const SET_VALUES = { reps: 'whole', weight: 'number', duration: 'whole', distance: 'number', rpe: 'number' } satisfies Shape
const TARGETS = {
  target_reps: 'whole', target_weight: 'number', target_duration: 'whole', target_distance: 'number',
} satisfies Shape
const WORKOUT: Shape = {
  duration: 'whole', started_at: 'instant', tz_offset_minutes: 'whole', program_id: 'whole', program_day_id: 'whole',
  exercises: { each: {
    exercise_id: 'whole', order_index: 'whole', rest_seconds: 'whole', superset_group: 'whole',
    sets: { each: { ...SET_VALUES, set_number: 'whole', program_set_id: 'whole' } },
  } },
}
const PROGRAM: Shape = { days: { each: { id: 'whole', exercises: { each: {
  exercise_id: 'whole', rest_seconds: 'whole', superset_group: 'whole',
  sets: { each: { ...TARGETS, set_number: 'whole' } },
} } } } }
const PATCH_SETS: Shape = { each: { ...TARGETS, id: 'whole' } }
const FOOD: Shape = {
  calories: 'number', protein: 'number', carbs: 'number', fat: 'number', fiber: 'number', servings: 'number',
  serving_quantity: 'number', logged_at: 'instant', tz_offset_minutes: 'whole',
}

const labels = (items: unknown) => list(items).map((r) => r.superset_group)

const group = sent('superset_group', gte(1), lte(999))
const duration = [gte(0), lte(MAX_DURATION_SECONDS)]
const distance = [gte(0), lte(MAX_DISTANCE_METERS)]
const rpe = [gte(0), lte(10)]

const loggedSet = all(number('duration', ...duration), number('distance', ...distance), number('rpe', ...rpe))
const workoutFields = all(
  word('name', required),
  rows('exercises', MAX_LIST, all(number('exercise_id', required), group, rows('sets', MAX_LIST, loggedSet))),
)

/**
 * POST and PUT workouts. `known` are the exercises there are; `update` for a PUT, which reads no
 * client id. The server trims no text here.
 */
export function workoutRefusal(
  req: Body, { known, update }: { known?: ReadonlySet<number>; update?: boolean } = {},
): Refusal | null {
  const bad = unread(req, WORKOUT)
  if (bad) return bad
  const blocks = list(req.exercises)
  const violations = workoutFields(req)
  if (!supersetsContiguous(labels(blocks))) violations.push(broke('SUPERSET_NOT_CONTIGUOUS'))
  if (blocks.reduce((n, b) => n + list(b.sets).length, 0) > MAX_WORKOUT_SETS) {
    violations.push(broke('TOO_MANY_WORKOUT_SETS', { max: MAX_WORKOUT_SETS }))
  }
  return invalid(violations)
    ?? (update ? null : clientId(req.client_id))
    ?? unknownExercise(blocks.map((b) => b.exercise_id), known)
}

/** A sent name as the server stores it: trimmed. */
const trimmedName = <T extends Body>(req: T, key = 'name'): T =>
  (given(req[key]) ? { ...req, [key]: trimSpace(text(req[key])) } : req)

/** The body of PATCH workouts/:id as the server stores it. */
export const normaliseWorkoutInfo = <T extends Body>(req: T): T => trimmedName(req)

const workoutInfo = all(sent('duration', gte(0), lte(604800)), sent('tz_offset_minutes', gte(-1080), lte(1080)))

/** PATCH workouts/:id. */
export function workoutInfoRefusal(req: Body): Refusal | null {
  const broken = unread(req, { duration: 'whole', started_at: 'instant', tz_offset_minutes: 'whole' })
    ?? invalid(workoutInfo(req))
  if (broken) return broken
  if (given(req.name) && !normaliseWorkoutInfo(req).name) return refuse(422, 'REQUIRED', { field: 'name' })
  // A time sent as Go's zero is no time.
  return req.started_at?.startsWith('0001-01-01T00:00:00') ? refuse(422, 'VALIDATION_FAILED') : null
}

const setValues = [
  sent('reps', gte(0), lte(10000)), sent('weight', gte(0), lte(1_000_000)), sent('duration', ...duration),
  sent('distance', ...distance), sent('rpe', ...rpe),
]

/** PATCH workouts/:id/sets/:setId. */
export const workoutSetRefusal = (req: Body): Refusal | null => unread(req, SET_VALUES) ?? invalid(all(...setValues)(req))

/** POST workouts/:id/exercises/:exId/sets. `sets` is how many the workout has already. */
export function addedSetRefusal(req: Body, sets = 0): Refusal | null {
  return unread(req, { ...SET_VALUES, set_number: 'whole' })
    ?? invalid(all(sent('set_number', gte(0)), ...setValues)(req))
    ?? clientId(req.client_id)
    ?? (sets >= MAX_WORKOUT_SETS ? refuse(422, 'TOO_MANY_WORKOUT_SETS', { max: MAX_WORKOUT_SETS }) : null)
}

const plannedSet = all(number('target_duration', ...duration), number('target_distance', ...distance))
const programFields = all(
  word('name', required),
  rows('days', MAX_LIST, rows('exercises', MAX_LIST, all(number('exercise_id', required), group, rows('sets', MAX_LIST, plannedSet)))),
)

/** POST and PUT programs. */
export function programRefusal(req: Body, known?: ReadonlySet<number>): Refusal | null {
  const bad = unread(req, PROGRAM)
  if (bad) return bad
  const days = list(req.days)
  const blocks = days.flatMap((d) => list(d.exercises))
  const count = days.length + blocks.length + blocks.reduce((n, b) => n + list(b.sets).length, 0)
  const violations = programFields(req)
  for (const day of days) {
    if (!day.is_rest_day && !supersetsContiguous(labels(day.exercises))) violations.push(broke('SUPERSET_NOT_CONTIGUOUS'))
  }
  if (count > MAX_PROGRAM_ROWS) violations.push(broke('TOO_MANY_PROGRAM_ROWS', { max: MAX_PROGRAM_ROWS }))
  return invalid(violations)
    ?? unknownExercise(days.filter((d) => !d.is_rest_day).flatMap((d) => list(d.exercises)).map((b) => b.exercise_id), known)
}

// The one-part requests of a program (backend/models/program_edit.go). What depends on the
// program as it stands is programChange.ts's to refuse.

const target = [
  sent('target_reps', gte(0), lte(10000)), sent('target_weight', gte(0), lte(1_000_000)),
  sent('target_duration', ...duration), sent('target_distance', ...distance),
]
const patchSets = rows('sets', MAX_LIST, all(...target))
const restSeconds = sent('rest_seconds', gte(0), lte(86400))
const position = sent('position', gte(0))

/** PUT programs/:id/day-order. */
export const programDayOrderRefusal = (req: Body): Refusal | null =>
  unread(req, { ids: { each: 'whole' } }) ?? invalid(all(rows('ids', MAX_LIST, () => []))(req))

/** POST programs/:id/days. */
export const addedDayRefusal = (req: Body): Refusal | null =>
  unread(req, { position: 'whole', copy_of: 'whole' }) ?? invalid(all(position)(req)) ?? clientId(req.client_id)

/** POST programs/:id/days/:dayId/exercises. */
export function addedExercisesRefusal(req: Body, known?: ReadonlySet<number>): Refusal | null {
  const exercises = rows('exercises', MAX_ADDED, all(number('exercise_id', required), restSeconds, patchSets))
  const items = list(req.exercises)
  return unread(req, { position: 'whole', exercises: { each: { exercise_id: 'whole', rest_seconds: 'whole', sets: PATCH_SETS } } })
    ?? invalid(all(position, exercises)(req))
    ?? items.map((x) => clientId(x.client_id)).find((r) => r !== null)
    ?? unknownExercise(items.map((x) => x.exercise_id), known)
}

/** PATCH programs/:id/days/:dayId/exercises/:exId. */
export function programExerciseRefusal(req: Body, known?: ReadonlySet<number>): Refusal | null {
  return unread(req, { exercise_id: 'whole', rest_seconds: 'whole', sets: PATCH_SETS })
    ?? invalid(all(sent('exercise_id', gt(0)), restSeconds, patchSets)(req))
    ?? (given(req.exercise_id) ? unknownExercise([req.exercise_id as number], known) : null)
}

/** PUT programs/:id/days/:dayId/order. */
export const programExerciseOrderRefusal = (req: Body): Refusal | null =>
  unread(req, { exercises: { each: { id: 'whole', superset_group: 'whole' } } }) ?? invalid(all(rows('exercises', MAX_LIST, all(group)))(req))

/** POST and PATCH weight; `update` for a PATCH, which reads no client id. */
export function weightRefusal(req: Body, update = false): Refusal | null {
  return unread(req, { weight: 'number', logged_at: 'instant' })
    ?? invalid(all(number('weight', required, gt(0), lte(MAX_WEIGHT_LBS)))(req))
    ?? (update ? null : clientId(req.client_id))
    ?? loggedOn(req.logged_on)
}

const nutrients = [
  ...['calories', 'protein', 'carbs', 'fat', 'fiber'].map((name) => number(name, gte(0))),
]
const servingFields = [
  number('serving_quantity', gte(0)),
  // omitempty on text: "" is not judged.
  ((b) => (b.serving_unit ? judged('serving_unit', b.serving_unit, [oneOf('g', 'ml')]) : [])) as Field,
]

// Lengths are bytes, checked in the order the form lists them.
const TEXTS = [
  ['name', 200, 'FOOD_NAME_TOO_LONG'],
  ['brand', 200, 'FOOD_BRAND_TOO_LONG'],
  ['serving_size', 100, 'SERVING_SIZE_TOO_LONG'],
  ['barcode', 50, 'BARCODE_TOO_LONG'],
  ['image_url', 500, 'IMAGE_URL_TOO_LONG'],
] as const

/** A food as the server stores it: name and brand trimmed, which is done before anything is judged. */
export const trimmedFood = <T extends Body>(req: T) =>
  ({ ...req, name: trimSpace(text(req.name)), brand: trimSpace(text(req.brand)) })

const textRefusal = (food: Body, texts: readonly (typeof TEXTS)[number][]): Refusal | null => {
  const long = texts.find(([key, max]) => bytes(food[key] ?? '') > max)
  return long ? refuse(400, long[2], { max: long[1] }) : null
}

const foodFields = all(
  word('name', required),
  word('meal', required, oneOf('breakfast', 'lunch', 'dinner', 'snacks')),
  ...nutrients,
  number('servings', gte(0), lte(MAX_SERVINGS)),
  ...servingFields,
  sent('tz_offset_minutes', gte(-1080), lte(1080)),
)

/** POST and PATCH food; `update` for a PATCH, which reads no client id. */
export function foodRefusal(req: Body, update = false): Refusal | null {
  const food = trimmedFood(req) as Body
  return unread(food, FOOD)
    ?? invalid(foodFields(food))
    ?? textRefusal(food, TEXTS)
    ?? (update ? null : clientId(food.client_id))
    ?? loggedOn(food.logged_on)
}

const savedFields = all(word('name', required), ...nutrients, ...servingFields)

/** POST food/saved. It keeps no picture, so its address is not judged. */
export function savedFoodRefusal(req: Body): Refusal | null {
  const food = trimmedFood(req) as Body
  return unread(food, FOOD) ?? invalid(savedFields(food)) ?? textRefusal(food, TEXTS.slice(0, 4))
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
  if (steps.some((s) => runes(s) > MAX_STEP_LENGTH)) return refuse(422, 'INSTRUCTION_TOO_LONG', { max: MAX_STEP_LENGTH })
  if (runes(req.description) > MAX_STEPS_TEXT) return refuse(422, 'INSTRUCTIONS_TEXT_TOO_LONG', { max: MAX_STEPS_TEXT })
  // The server caps the secondary muscles as they stand after repeats are dropped.
  const broken = invalid(all(
    word('name', required, maxText(100)),
    word('muscle_group', required),
    rows('secondary_muscles', MAX_SECONDARY_MUSCLES, () => []),
  )(req))
  if (broken) return broken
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
  if (!update && others.length >= MAX_CUSTOM_EXERCISES) return refuse(409, 'CUSTOM_EXERCISE_LIMIT', { limit: MAX_CUSTOM_EXERCISES })
  return others.some((n) => equalFold(n, req.name)) ? refuse(409, 'EXERCISE_NAME_TAKEN', { name: req.name }) : null
}

const plate = (size: number, i: number) => judged(`sizes[${i}]`, size, [gt(0), lte(200)])
const plateSet = all(
  number('bar', gte(0), lte(200)),
  (b) => {
    const over = judged('sizes', b.sizes, [maxItems(20)])
    return over.length ? over : ((b.sizes as number[] | undefined) ?? []).flatMap(plate)
  },
)
const plates = (name: string): Field => (b) => (given(b[name]) ? plateSet(b[name]) : [])
/** A goal or experience of "" clears it, and is not judged. */
const choice = (name: string, ...words: string[]): Field => (b) => (b[name] ? judged(name, b[name], [oneOf(...words)]) : [])

const settingsFields = all(
  sent('weight_unit', oneOf('lbs', 'kg')),
  sent('distance_unit', oneOf('km', 'mi')),
  ...['calorie_target', 'protein_target', 'carb_target', 'fat_target'].map((name) => sent(name, gte(0))),
  sent('display_name', maxText(MAX_DISPLAY_NAME_LEN)),
  choice('goal', 'build_muscle', 'get_stronger', 'lose_weight', 'stay_consistent'),
  choice('experience', 'new', 'some', 'experienced'),
  sent('days_per_week', gte(0), lte(7)),
  plates('plates_lbs'),
  plates('plates_kg'),
)

/** The body of PUT settings as the server stores it. */
export const normaliseSettings = <T extends Body>(req: T): T => trimmedName(req, 'display_name')

/** Gear the list knows, each once. */
const unknownGear = (v: unknown): Refusal | null => {
  const equipment = list(v) as unknown as string[]
  const known = equipment.every((e) => taxonomy.equipment.includes(e)) && new Set(equipment).size === equipment.length
  return known ? null : refuse(422, 'INVALID_TAXONOMY', { field: 'equipment' })
}

const starterFields = all(
  word('client_id', required),
  choice('goal', 'build_muscle', 'get_stronger', 'lose_weight', 'stay_consistent'),
  number('days_per_week', gte(2), lte(6)),
  choice('experience', 'new', 'some', 'experienced'),
  rows('equipment', 12, () => []),
)

/** POST programs/starter. */
export const starterRefusal = (req: Body): Refusal | null =>
  unread(req, { days_per_week: 'whole' })
    ?? invalid(starterFields(req))
    ?? clientId(req.client_id)
    ?? unknownGear(req.equipment)

const zoneExists = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

/** PUT settings. */
export function settingsRefusal(input: Body): Refusal | null {
  const req = normaliseSettings(input)
  if (given(req.display_name) && hasControl(text(req.display_name))) return refuse(400, 'DISPLAY_NAME_CONTROL_CHARS')
  const broken = invalid(settingsFields(req), 400, 'INVALID_FIELDS')
  if (broken) return broken
  const gear = given(req.equipment) ? unknownGear(req.equipment) : null
  if (gear) return gear
  if (given(req.timezone)) {
    if (!req.timezone) return refuse(400, 'TIMEZONE_EMPTY')
    if (!zoneExists(text(req.timezone))) return refuse(400, 'UNKNOWN_TIMEZONE', { timezone: text(req.timezone) })
  }
  return null
}
