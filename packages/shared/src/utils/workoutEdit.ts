import type { ActiveSessionExercise, Set as WorkoutSet, UpdateWorkoutInfoRequest, Workout, WorkoutExercise, WorkoutSets } from '../types'
import { workoutDay } from './dateUtils'
import { EditError, rowNames } from './edits'
import { normaliseSupersets } from './supersets'
import { uuidV4 } from './uuid'

// A finished workout changed. `WorkoutChange` is anything a person does on its page, on rows named
// by `key`; `WorkoutField` is the part of it that may wait without signal: this field of this id is
// now this. Everything else is made on the workout as just read, and never kept.

export type EditSet = WorkoutSet & { key: string }
export type EditExercise = Omit<WorkoutExercise, 'sets'> & { key: string; sets: EditSet[] }
export type EditableWorkout = Omit<Workout, 'exercises'> & { exercises: EditExercise[] }

export type SetPatch = Partial<Pick<WorkoutSet, 'reps' | 'weight' | 'duration' | 'distance' | 'rpe' | 'is_warmup'>>

export type WorkoutChange =
  | { t: 'info'; patch: Pick<UpdateWorkoutInfoRequest, 'name' | 'notes' | 'duration' | 'started_at'> }
  | { t: 'set'; ex: string; set: string; patch: SetPatch }
  /** `key` is also the client_id it is sent under; `at` is its place from 0. */
  | { t: 'addSet'; ex: string; key: string; values: SetPatch; at: number }
  | { t: 'removeSet'; ex: string; set: string }
  /** `groups` gives back the superset labels a removal took from its neighbours. */
  | { t: 'addExercise'; row: EditExercise; at: number; groups?: Record<string, number | null> }
  | { t: 'removeExercise'; ex: string }
  /** The exercises in their order, each with its superset. No server changes this on its own. */
  | { t: 'rows'; rows: { key: string; group: number | null }[] }
  | { t: 'exercise'; ex: string; patch: { notes?: string; rest_seconds?: number } }

const named = (exercises: EditExercise[] = []) => rowNames(exercises.flatMap((e) => [['e', e] as const, ...e.sets.map((s) => ['s', s] as const)]))

/** `held`: the copy already open, whose names for rows (by id) are kept. */
export const editableWorkout = (w: Workout, held?: EditableWorkout): EditableWorkout => {
  const name = named(held?.exercises)
  return { ...w, exercises: (w.exercises ?? []).map((ex) => ({ ...ex, key: name('e', ex), sets: (ex.sets ?? []).map((s) => ({ ...s, key: name('s', s) })) })) }
}

// The answer to our own save of the whole of `sent`: its rows come back in the order sent, under new
// ids, so there and only there a name is carried over by place.
const byPlace = (w: Workout, sent: EditableWorkout): EditableWorkout => {
  const read = editableWorkout(w)
  return {
    ...read,
    exercises: read.exercises.map((ex, i) => ({ ...ex, key: sent.exercises[i]?.key ?? ex.key, sets: ex.sets.map((s, j) => ({ ...s, key: sent.exercises[i]?.sets[j]?.key ?? s.key })) })),
  }
}

const numbered = (sets: EditSet[]): EditSet[] => sets.map((s, i) => (s.set_number === i + 1 ? s : { ...s, set_number: i + 1 }))

const onExercise = (w: EditableWorkout, key: string, fn: (ex: EditExercise) => EditExercise): EditableWorkout => ({
  ...w,
  exercises: w.exercises.map((ex) => (ex.key === key ? fn(ex) : ex)),
})

const newSet = (key: string, values: SetPatch): EditSet => ({ key, client_id: key, set_number: 0, reps: 0, weight: 0, duration: 0, distance: 0, ...values })

export function applyWorkoutChange(w: EditableWorkout, c: WorkoutChange): EditableWorkout {
  switch (c.t) {
    case 'info': return { ...w, ...c.patch }
    case 'set': return onExercise(w, c.ex, (ex) => ({ ...ex, sets: ex.sets.map((s) => (s.key === c.set ? { ...s, ...c.patch } : s)) }))
    case 'addSet': return onExercise(w, c.ex, (ex) => (ex.sets.some((s) => s.key === c.key)
      ? ex
      : { ...ex, sets: numbered([...ex.sets.slice(0, c.at), newSet(c.key, c.values), ...ex.sets.slice(c.at)]) }))
    case 'removeSet': return onExercise(w, c.ex, (ex) => ({ ...ex, sets: numbered(ex.sets.filter((s) => s.key !== c.set)) }))
    case 'addExercise': {
      if (w.exercises.some((ex) => ex.key === c.row.key)) return w
      const rows = [...w.exercises.slice(0, c.at), c.row, ...w.exercises.slice(c.at)]
      return { ...w, exercises: c.groups ? rows.map((r) => (r.key in c.groups! ? { ...r, superset_group: c.groups![r.key] } : r)) : rows }
    }
    case 'exercise': return onExercise(w, c.ex, (ex) => ({ ...ex, ...c.patch }))
    case 'rows': {
      const at = new Map(w.exercises.map((ex) => [ex.key, ex]))
      const named = c.rows.flatMap((r) => (at.has(r.key) ? [{ ...at.get(r.key)!, superset_group: r.group }] : []))
      // One added since stays, after them.
      const listed = new Set(c.rows.map((r) => r.key))
      return { ...w, exercises: normaliseSupersets([...named, ...w.exercises.filter((ex) => !listed.has(ex.key))]) }
    }
    case 'removeExercise': return { ...w, exercises: normaliseSupersets(w.exercises.filter((ex) => ex.key !== c.ex)) }
  }
}

const setValues = (s: EditSet): SetPatch => ({
  reps: s.reps, weight: s.weight, duration: s.duration ?? 0, distance: s.distance ?? 0, rpe: s.rpe ?? 0, is_warmup: !!s.is_warmup,
})

/** The exercises as a `rows` change names them. */
export const exerciseRows = (exercises: Pick<EditExercise, 'key' | 'superset_group'>[]) =>
  exercises.map((ex) => ({ key: ex.key, group: ex.superset_group ?? null }))

/** The change that takes `c` back, read from the workout as it was before it. */
export function undoOfWorkoutChange(before: EditableWorkout, c: WorkoutChange): WorkoutChange | null {
  if (c.t === 'info') {
    const was = { name: before.name, notes: before.notes ?? '', duration: before.duration, started_at: before.started_at }
    return { t: 'info', patch: Object.fromEntries(Object.keys(c.patch).map((k) => [k, was[k as keyof typeof was]])) }
  }
  if (c.t === 'addExercise') return { t: 'removeExercise', ex: c.row.key }
  if (c.t === 'rows') return { t: 'rows', rows: exerciseRows(before.exercises) }
  const at = before.exercises.findIndex((ex) => ex.key === c.ex)
  const ex = before.exercises[at]
  if (!ex) return null
  if (c.t === 'removeExercise') {
    return { t: 'addExercise', row: ex, at, groups: Object.fromEntries(before.exercises.map((r) => [r.key, r.superset_group ?? null])) }
  }
  if (c.t === 'exercise') {
    const was = { notes: ex.notes ?? '', rest_seconds: ex.rest_seconds ?? 0 }
    return { t: 'exercise', ex: c.ex, patch: Object.fromEntries(Object.keys(c.patch).map((k) => [k, was[k as keyof typeof was]])) }
  }
  if (c.t === 'addSet') return { t: 'removeSet', ex: c.ex, set: c.key }
  const i = ex.sets.findIndex((s) => s.key === c.set)
  const set = ex.sets[i]
  if (!set) return null
  // A new key: a removed client_id adds nothing.
  if (c.t === 'removeSet') return { t: 'addSet', ex: c.ex, key: uuidV4(), values: setValues(set), at: i }
  const was = setValues(set)
  return { t: 'set', ex: c.ex, set: c.set, patch: Object.fromEntries(Object.keys(c.patch).map((k) => [k, was[k as keyof SetPatch]])) }
}

/** The day moved, the clock where it happened left as it was. */
export const movedToDay = (w: { started_at: string; tz_offset_minutes?: number }, day: string): string =>
  new Date(Date.parse(w.started_at) + Date.parse(day) - Date.parse(workoutDay(w))).toISOString()

/** The whole workout as PUT takes it: stored values, so nothing is rounded on the way. */
export const workoutUpdateRequest = (w: EditableWorkout) => ({
  name: w.name,
  notes: w.notes ?? '',
  duration: w.duration,
  started_at: w.started_at,
  // Named even when unknown, or the client stamps this device's.
  tz_offset_minutes: w.tz_offset_minutes,
  exercises: w.exercises.map((ex) => ({
    exercise_id: ex.exercise_id,
    notes: ex.notes ?? '',
    rest_seconds: ex.rest_seconds,
    superset_group: ex.superset_group ?? null,
    sets: ex.sets.map((s, i) => ({ set_number: i + 1, ...setValues(s) })),
  })),
})

export interface WorkoutWrites {
  updateInfo: (id: number, data: UpdateWorkoutInfoRequest) => Promise<Omit<Workout, 'exercises'>>
  addSet: (id: number, workoutExerciseId: number, data: SetPatch & { client_id?: string; set_number?: number }) => Promise<WorkoutSets>
  updateSet: (id: number, setId: number, data: SetPatch) => Promise<WorkoutSets>
  removeSet: (id: number, setId: number) => Promise<WorkoutSets>
  update: (id: number, data: ReturnType<typeof workoutUpdateRequest>) => Promise<Workout>
}

// ---- what may wait without signal

export type WorkoutField =
  | { t: 'info'; patch: Extract<WorkoutChange, { t: 'info' }>['patch'] }
  | { t: 'set'; set: number; patch: SetPatch }

/** A change as the field changes that may wait, or itself, which needs signal. */
export function splitWorkoutChange(w: EditableWorkout, c: WorkoutChange): { fields: WorkoutField[]; rest: WorkoutChange | null } {
  if (c.t === 'info') return { fields: [c], rest: null }
  const set = c.t === 'set' ? w.exercises.find((ex) => ex.key === c.ex)?.sets.find((s) => s.key === c.set)?.id : undefined
  return c.t === 'set' && set != null ? { fields: [{ t: 'set', set, patch: c.patch }], rest: null } : { fields: [], rest: c }
}

export function applyWorkoutField(w: EditableWorkout, c: WorkoutField): EditableWorkout {
  if (c.t === 'info') return { ...w, ...c.patch }
  return { ...w, exercises: w.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((s) => (s.id === c.set ? { ...s, ...c.patch } : s)) })) }
}

export async function sendWorkoutField(api: WorkoutWrites, confirmed: EditableWorkout, c: WorkoutField): Promise<EditableWorkout> {
  if (c.t === 'info') {
    const { exercises: _none, ...saved } = await api.updateInfo(confirmed.id, {
      ...c.patch,
      ...(c.patch.started_at && confirmed.tz_offset_minutes != null ? { tz_offset_minutes: confirmed.tz_offset_minutes } : {}),
    }) as Workout
    return { ...applyWorkoutField(confirmed, c), ...saved, exercises: confirmed.exercises }
  }
  const answer = await api.updateSet(confirmed.id, c.set, c.patch)
  return withSets(applyWorkoutField(confirmed, c), answer)
}

const withSets = (w: EditableWorkout, answer: WorkoutSets): EditableWorkout => ({
  ...w,
  exercises: w.exercises.map((ex) => {
    if (ex.id !== answer.workout_exercise_id) return ex
    const name = rowNames(ex.sets.map((s) => ['s', s] as const))
    return { ...ex, sets: (answer.sets ?? []).map((s) => ({ ...s, key: name('s', s) })) }
  }),
})

// ---- what needs signal

/** Makes `c` on `now`, the workout as just read, and answers the server's copy. `parts`: the server
 *  changes one part at a time (/info `workout_edits`). */
export async function sendWorkoutChange(api: WorkoutWrites, now: EditableWorkout, c: WorkoutChange, parts: boolean): Promise<EditableWorkout> {
  const block = 'ex' in c ? now.exercises.find((ex) => ex.key === c.ex) : undefined
  const set = c.t === 'set' || c.t === 'removeSet' ? block?.sets.find((s) => s.key === c.set) : undefined
  // Gone elsewhere since it was asked for: said, never passed over.
  if (('ex' in c && !block) || ((c.t === 'set' || c.t === 'removeSet') && !set)) throw new EditError('row')
  const next = applyWorkoutChange(now, c)
  if (!parts || c.t === 'addExercise' || c.t === 'removeExercise' || c.t === 'rows' || c.t === 'exercise') {
    return byPlace(await api.update(now.id, workoutUpdateRequest(next)), next)
  }
  if (c.t === 'info') return sendWorkoutField(api, now, c)
  if (c.t === 'addSet') return withSets(next, await api.addSet(now.id, block!.id!, { ...c.values, client_id: c.key, set_number: c.at + 1 }))
  if (c.t === 'set') return withSets(next, await api.updateSet(now.id, set!.id!, c.patch))
  const answer = await api.removeSet(now.id, set!.id!)
  return answer.workout_exercise_id ? withSets(next, answer) : next
}

/** A finished workout as one to do now: the same exercises and sets, nothing ticked. */
export const sessionFromWorkout = (w: Pick<EditableWorkout, 'exercises'>): ActiveSessionExercise[] =>
  w.exercises.map((ex) => ({
    exercise_id: ex.exercise_id,
    exercise: ex.exercise,
    notes: ex.notes ?? '',
    rest_seconds: ex.rest_seconds,
    superset_group: ex.superset_group ?? null,
    sets: ex.sets.map((s, i) => ({
      set_number: i + 1,
      target_reps: s.reps,
      target_weight: s.weight,
      ...(s.duration ? { target_duration: s.duration } : {}),
      ...(s.distance ? { target_distance: s.distance } : {}),
      actual_reps: s.reps,
      actual_weight: s.weight,
      completed: false,
      ...(s.is_warmup ? { is_warmup: true } : {}),
    })),
  }))
