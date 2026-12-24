import { workoutTitle } from './programUtils'
import type { ExerciseBests, Workout, WorkoutExercise } from '../types'
import { addDays, weekdayOf, workoutDay } from './dateUtils'
import { isBodyOnly, liftPictureOf, type LiftPicture, type PictureExercise } from './liftPicture'
import { beatsSet } from './records'
import { countsForWeightStats, setInputs, trackingTypeOf } from './trackingType'
import { calcVolume, muscleBalanceSets } from './workout'

// What Progress, Training says, worked out from the workouts themselves. Weights are stored pounds.
// Every window is counted in calendar days back from `today`, on each workout's own day.

export type Range = 'm' | 't' | 'y'
export type Look = 'now' | Range
export const RANGES: readonly Range[] = ['y', 't', 'm']
export const RANGE_DAYS: Record<Range, number> = { m: 28, t: 84, y: 364 }
export const RACK_LIFTS = 4

export interface LiftSet { weight: number; reps: number }

export interface RackLift {
  exerciseId: number
  name: string
  picture: LiftPicture
  /** Done with the body: its weights are added ones, and none is written as reps. */
  bodyweight: boolean
  /** The heaviest this person ever used there: what a stack is measured against. */
  heaviest: number
  /** Working sets in the range. */
  sets: number
  /** The best real set around now and around each look back; a look with no set has none. */
  looks: Partial<Record<Look, LiftSet>>
}

/** What the plate maths and the object pictures ask: a bar, the body alone, or anything else. */
export const liftKindOf = (equipment: string | undefined): 'bar' | 'body' | 'other' =>
  isBodyOnly(equipment) ? 'body' : liftPictureOf({ equipment }) === 'bar' ? 'bar' : 'other'

/**
 * What a logged lift is drawn as; null for a bar or dumbbells with no weight noted, which would be
 * drawn as something they were not. A stack then has no slab up, which says nothing false.
 */
export const bestPicture = (
  b: PictureExercise & Pick<ExerciseBests, 'bodyweight' | 'heaviest'>,
): LiftPicture | null => {
  const picture = liftPictureOf(b)
  return b.bodyweight && !(b.heaviest > 0) && (picture === 'bar' || picture === 'dumbbells') ? null : picture
}

// The set that stands for a window: the highest estimated single, the weight really lifted.
const best = <T extends LiftSet>(sets: T[], bodyweight: boolean): T | undefined =>
  sets.reduce<T | undefined>((a, b) => (!a || beatsSet(b, a, bodyweight) ? b : a), undefined)

interface Done { day: string; workoutId: number; sets: LiftSet[] }
interface History { exercise: WorkoutExercise['exercise']; id: number; done: Done[] }

// Every exercise whose sets are a weight and reps (or reps alone), oldest first.
const byDay = (a: Workout, b: Workout) => workoutDay(a).localeCompare(workoutDay(b)) || a.started_at.localeCompare(b.started_at)

const histories = (workouts: Workout[], order = byDay): History[] => {
  const byId = new Map<number, History>()
  const ordered = [...workouts].sort(order)
  for (const w of ordered) {
    const day = workoutDay(w)
    for (const we of w.exercises ?? []) {
      const type = trackingTypeOf(we.exercise)
      const inputs = setInputs(type)
      if (!inputs.reps) continue
      const sets = (we.sets ?? []).filter(countsForWeightStats).map((s) => ({ weight: s.weight ?? 0, reps: s.reps }))
      if (!sets.length) continue
      let h = byId.get(we.exercise_id)
      if (!h) byId.set(we.exercise_id, (h = { exercise: we.exercise, id: we.exercise_id, done: [] }))
      h.exercise = we.exercise
      // The same exercise twice in a workout is one time it was done.
      const last = h.done[h.done.length - 1]
      if (last?.workoutId === w.id) last.sets.push(...sets)
      else h.done.push({ day, workoutId: w.id, sets })
    }
  }
  return [...byId.values()]
}

const isPureBodyweight = (h: History) => h.done.every((d) => d.sets.every((s) => !(s.weight > 0)))

// The server's windows: the 28 days up to today, and the 28 around the day N weeks before it.
const lookWindow = (look: Look, today: string): [string, string] => {
  if (look === 'now') return [addDays(today, -27), today]
  const day = addDays(today, -RANGE_DAYS[look])
  return [addDays(day, -14), addDays(day, 13)]
}

/**
 * What GET /stats/bests answers, worked out from the workouts: for a server without the route, and
 * for the first visit before its answer is here.
 */
export function bestsFromWorkouts(
  workouts: Workout[], today: string,
  /** Which workout stands first among equal sets; the phone backend asks for the server's order. */
  order?: (a: Workout, b: Workout) => number,
): ExerciseBests[] {
  return histories(workouts, order).map((h) => {
    const equipment = h.exercise?.equipment ?? ''
    const every = h.done.flatMap((d) => d.sets.map((s) => ({ ...s, day: d.day })))
    const bodyweight = isBodyOnly(equipment) || isPureBodyweight(h)
    // A set with no weight says nothing about a weighted lift.
    const counted = bodyweight ? every : every.filter((s) => s.weight > 0)
    const bestIn = ([a, b]: [string, string]) => best(counted.filter((s) => s.day >= a && s.day <= b), bodyweight)
    const setsIn = (range: Range) => {
      const from = addDays(today, 1 - RANGE_DAYS[range])
      return every.filter((s) => s.day >= from && s.day <= today).length
    }
    return {
      exercise_id: h.id,
      name: h.exercise?.name ?? '',
      catalog_name: h.exercise?.catalog_name,
      is_custom: h.exercise?.is_custom,
      equipment,
      bodyweight,
      best_set: best(counted, bodyweight) ?? null,
      heaviest: Math.max(0, ...every.map((s) => s.weight)),
      now: bestIn(lookWindow('now', today)),
      ago_4: bestIn(lookWindow('m', today)),
      ago_12: bestIn(lookWindow('t', today)),
      ago_52: bestIn(lookWindow('y', today)),
      sets_4: setsIn('m'),
      sets_12: setsIn('t'),
      sets_52: setsIn('y'),
    }
  })
}

const AGO = { now: 'now', m: 'ago_4', t: 'ago_12', y: 'ago_52' } as const
const SETS = { m: 'sets_4', t: 'sets_12', y: 'sets_52' } as const

/** The four lifts with the most sets in the range, heaviest on top and bodyweight last. */
export function rackLifts(bests: ExerciseBests[], range: Range): RackLift[] {
  const all: RackLift[] = []
  for (const b of bests) {
    const picture = bestPicture(b)
    const sets = b[SETS[range]]
    if (!picture || !sets || !b.now) continue
    const looks: RackLift['looks'] = {}
    for (const look of Object.keys(AGO) as Look[]) {
      const set = b[AGO[look]]
      if (set) looks[look] = { weight: set.weight, reps: set.reps }
    }
    all.push({ exerciseId: b.exercise_id, name: b.name, picture, bodyweight: b.bodyweight, heaviest: b.heaviest, sets, looks })
  }
  return all
    .sort((a, b) => b.sets - a.sets || a.exerciseId - b.exerciseId)
    .slice(0, RACK_LIFTS)
    .sort((a, b) => Number(a.bodyweight) - Number(b.bodyweight) || b.looks.now!.weight - a.looks.now!.weight || b.sets - a.sets)
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.05
/** Heavier than then; with no weight on either side, more reps. A higher estimate alone claims nothing. */
export const heavier = (now: LiftSet, then: LiftSet): boolean =>
  now.weight === 0 && then.weight === 0 ? now.reps > then.reps : now.weight > then.weight && !same(now.weight, then.weight)
export const moreReps = (now: LiftSet, then: LiftSet): boolean => now.weight > 0 && same(now.weight, then.weight) && now.reps > then.reps

/** The looks back that have something to show. */
export const looksBack = (lifts: RackLift[]): Range[] => RANGES.filter((r) => lifts.some((l) => l.looks[r]))

export interface Comparison { compared: number; up: number; moreReps: number }

export const compareLifts = (lifts: RackLift[], range: Range): Comparison => {
  const pairs = lifts.flatMap((l) => (l.looks[range] ? [[l.looks.now!, l.looks[range]!] as const] : []))
  return {
    compared: pairs.length,
    up: pairs.filter(([n, t]) => heavier(n, t)).length,
    moreReps: pairs.filter(([n, t]) => moreReps(n, t)).length,
  }
}

export interface TowerPlate {
  /** The workout, or the Monday of a week in a year's tower. */
  key: string
  workoutId?: number
  name: string
  day: string
  lbs: number
  workouts: number
  /** Which of the plate colours: one for each day of a program, by month in turn for a year. */
  colour: number
}

export interface Tower {
  /** Newest first: the top plate. */
  plates: TowerPlate[]
  /** The same length of time before, pounds only; empty for a year. */
  before: number[]
  workouts: number
  lbs: number
}

export const mondayOf = (day: string): string => addDays(day, -((weekdayOf(day) + 6) % 7))

const newestFirst = (workouts: Workout[]) =>
  [...workouts].sort((a, b) => workoutDay(b).localeCompare(workoutDay(a)) || b.started_at.localeCompare(a.started_at))

const USUAL_DAYS = ['push', 'pull', 'legs']

// "Push A" and "Push B" are one kind of day. A workout does not say which program day it was.
const dayKind = (name: string) => name.trim().split(/\s+/)[0]?.toLowerCase() ?? ''

/**
 * A colour (0 to 3) for each kind of day. Push, pull and legs keep their own; other kinds take
 * theirs in the order they first came up, so names are given oldest first and the colours stay put.
 */
export function dayColours(names: string[]): (name: string) => number {
  const other: string[] = []
  for (const name of names) {
    const kind = dayKind(name)
    if (!USUAL_DAYS.includes(kind) && !other.includes(kind)) other.push(kind)
  }
  const kinds = names.some((n) => USUAL_DAYS.includes(dayKind(n))) ? [...USUAL_DAYS, ...other] : other
  return (name) => kinds.indexOf(dayKind(name)) % 4
}

export function towerOf(workouts: Workout[], today: string, range: Range): Tower {
  const days = RANGE_DAYS[range]
  const from = range === 'y' ? addDays(mondayOf(today), -51 * 7) : addDays(today, 1 - days)
  const ordered = newestFirst(workouts)
  const inside = ordered.filter((w) => workoutDay(w) >= from && workoutDay(w) <= today)
  const lbs = inside.reduce((n, w) => n + calcVolume(w), 0)

  if (range === 'y') {
    const weeks = new Map<string, TowerPlate>()
    for (const w of inside) {
      const monday = mondayOf(workoutDay(w))
      const p = weeks.get(monday) ?? { key: monday, name: '', day: monday, lbs: 0, workouts: 0, colour: Number(monday.slice(5, 7)) % 4 }
      p.lbs += calcVolume(w)
      p.workouts++
      weeks.set(monday, p)
    }
    return { plates: [...weeks.values()], before: [], workouts: inside.length, lbs }
  }

  const colourOf = dayColours([...inside].reverse().map((w) => w.name))
  const was = addDays(from, -days)
  return {
    plates: inside.map((w) => ({
      key: String(w.id), workoutId: w.id, name: workoutTitle(w), day: workoutDay(w), lbs: calcVolume(w), workouts: 1,
      colour: colourOf(w.name),
    })),
    before: ordered.filter((w) => workoutDay(w) >= was && workoutDay(w) < from).map((w) => calcVolume(w)),
    workouts: inside.length,
    lbs,
  }
}

export interface NewBest { exerciseId: number; name: string; workoutId: number; day: string; set: LiftSet }

/**
 * The times a lift went past everything before it: a heavier weight, or for bodyweight more reps.
 * The first time an exercise was done is not a best. Newest first.
 */
export function newBests(workouts: Workout[]): NewBest[] {
  const found: NewBest[] = []
  for (const h of histories(workouts)) {
    const body = isPureBodyweight(h)
    const score = (s: LiftSet) => (body ? s.reps : s.weight)
    let top = 0
    h.done.forEach((d, i) => {
      const set = d.sets.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && b.reps > a.reps) ? b : a))
      if (i > 0 && top > 0 && score(set) > top + 0.05) found.push({ exerciseId: h.id, name: h.exercise?.name ?? '', workoutId: d.workoutId, day: d.day, set })
      top = Math.max(top, score(set))
    })
  }
  return found.sort((a, b) => b.day.localeCompare(a.day) || b.workoutId - a.workoutId)
}

export interface TrainingSummary {
  /** Sets by muscle group in the range, most first. */
  muscles: { muscle: string; sets: number }[]
  perWeek: number
  /** Exercises ever done. */
  exercises: number
}

export function trainingSummary(workouts: Workout[], today: string, range: Range): TrainingSummary {
  const from = addDays(today, 1 - RANGE_DAYS[range])
  const muscles = new Map<string, number>()
  const exercises = new Set<number>()
  let inside = 0
  let first = today
  for (const w of workouts) {
    const day = workoutDay(w)
    if (day < first) first = day
    for (const we of w.exercises ?? []) exercises.add(we.exercise_id)
    if (day < from || day > today) continue
    inside++
    for (const we of w.exercises ?? []) {
      const n = muscleBalanceSets(we)
      const muscle = we.exercise?.muscle_group
      if (n && muscle) muscles.set(muscle, (muscles.get(muscle) ?? 0) + n)
    }
  }
  // Someone three weeks in has not had twelve weeks to train in.
  let since = 0
  while (since < RANGE_DAYS[range] && addDays(today, -since) > first) since++
  const weeks = Math.max(1, Math.min(RANGE_DAYS[range], since + 1) / 7)
  return {
    muscles: [...muscles].map(([muscle, sets]) => ({ muscle, sets })).sort((a, b) => b.sets - a.sets),
    perWeek: Math.round((inside / weeks) * 10) / 10,
    exercises: exercises.size,
  }
}
