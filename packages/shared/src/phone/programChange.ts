// Writing a program: made whole, saved whole, or one part at a time with 30-day Undo. The server
// does the same (backend/stores/program.go Create and Update, program_edit.go, program_removed.go),
// and cases/programChange.json holds both to it: change a rule there first.
//
// Nothing here changes what it is given. A refusal is thrown in the server's shape, and then
// nothing has changed.
import './marker'
import { phoneError } from '../backend'
import type {
  AddProgramDayRequest, AddProgramExercisesRequest, Exercise, PlannedSet, ProgramChange, ProgramSet,
  UpdateProgramExerciseRequest,
} from '../types'
import { supersetsContiguous } from '../utils/supersets'
import type { TrackingType } from '../utils/trackingType'
import { trimSpace } from './goText'
import { MAX_PROGRAM_ROWS } from './limits'
import { programRound, type RoundWorkout } from './nextDay'
import {
  dayView, lastRemovedFirst, putBack,
  type DayDoc, type ProgramDoc, type ProgramRow, type RemovedDay, type RemovedRow,
} from './programDoc'

/** How long a removed row can be restored. It is cleared by the first change to its program after. */
const REMOVED_ROW_DAYS = 30

export interface ChangeContext {
  /** ISO instant. */
  now: string
  /** A new number for a row. Numbers only grow, so a later row has a higher one. */
  nextId: (kind: 'day' | 'exercise' | 'set') => number
  /** As this person sees the exercise. */
  trackingType: (exerciseId: number) => TrackingType
  /** The person's other programs, for a day copied from one. */
  others?: ProgramDoc[]
}

export interface ProgramRequest {
  name: string
  notes?: string
  days: {
    id?: number
    name?: string
    is_rest_day?: boolean
    exercises?: {
      exercise_id: number
      notes?: string
      rest_seconds?: number
      superset_group?: number | null
      sets?: (PlannedSet & { set_number?: number })[]
    }[]
  }[]
  day_ids_known?: boolean
}

export type ProgramEdit =
  | { type: 'updateInfo'; name?: string; notes?: string }
  | { type: 'orderDays'; ids: number[] }
  | { type: 'addDay'; data: AddProgramDayRequest }
  | { type: 'updateDay'; dayId: number; name?: string; is_rest_day?: boolean }
  | { type: 'removeDay'; dayId: number }
  | { type: 'restoreDay'; dayId: number }
  | { type: 'addExercises'; dayId: number; data: AddProgramExercisesRequest }
  | { type: 'updateExercise'; dayId: number; rowId: number; data: UpdateProgramExerciseRequest }
  | { type: 'removeExercise'; dayId: number; rowId: number }
  | { type: 'restoreExercise'; dayId: number; rowId: number }
  | { type: 'orderExercises'; dayId: number; exercises: { id: number; superset_group: number | null }[] }

export interface Changed<W> {
  program: ProgramDoc
  /** The workouts, with the links this change dropped. Unchanged ones are the objects given. */
  workouts: W[]
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const notFound = () => phoneError(404, 'ENTRY_NOT_FOUND')

/** A day that is gone or has become a rest day has no place in a round: its workouts lose the link. */
function dropLinks<W extends RoundWorkout>(workouts: W[], dayIds: Set<number>): W[] {
  return workouts.map((w) => (w.program_day_id != null && dayIds.has(w.program_day_id)
    ? { ...w, program_day_id: undefined, program_day_dropped: true }
    : w))
}

/** A deleted program takes its days with it: workouts stop naming them. */
export function unlinkDeletedProgram<W extends RoundWorkout>(program: ProgramDoc, workouts: W[]): W[] {
  const days = new Set([...program.days, ...program.removed_days].map((d) => d.id))
  return workouts.map((w) => (w.program_day_id != null && days.has(w.program_day_id)
    ? { ...w, program_day_id: undefined }
    : w))
}

// The server's labels: only a label two rows share stays, renumbered in row order. By count, not
// by run, unlike normaliseSupersets: a restored exercise can stand between two that are linked.
function numberGroups(rows: ProgramRow[]): void {
  const counts = new Map<number, number>()
  for (const r of rows) if (r.superset_group != null) counts.set(r.superset_group, (counts.get(r.superset_group) ?? 0) + 1)
  const numbers = new Map<number, number>()
  for (const r of rows) {
    const g = r.superset_group
    if (g == null || counts.get(g)! < 2) r.superset_group = null
    else {
      if (!numbers.has(g)) numbers.set(g, numbers.size + 1)
      r.superset_group = numbers.get(g)!
    }
  }
}

function newSet(planned: PlannedSet, number: number, ctx: ChangeContext): ProgramSet {
  return {
    id: ctx.nextId('set'),
    set_number: number,
    target_reps: planned.target_reps ?? 0,
    target_weight: planned.target_weight ?? 0,
    target_duration: planned.target_duration ?? 0,
    target_distance: planned.target_distance ?? 0,
  }
}

/** A day of a whole-program save: rows, then each row's sets, numbered in that order. */
function newRows(exercises: NonNullable<ProgramRequest['days'][number]['exercises']>, ctx: ChangeContext): ProgramRow[] {
  const rows = exercises.map((ex): ProgramRow => {
    const id = ctx.nextId('exercise')
    return {
      id,
      exercise_id: ex.exercise_id,
      notes: ex.notes ?? '',
      rest_seconds: ex.rest_seconds ?? 0,
      superset_group: ex.superset_group ?? null,
      sets: (ex.sets ?? []).map((s, j) => newSet(s, s.set_number || j + 1, ctx))
        .sort((a, b) => a.set_number - b.set_number),
    }
  })
  numberGroups(rows)
  return rows
}

function newDay(day: ProgramRequest['days'][number], ctx: ChangeContext): DayDoc {
  const id = ctx.nextId('day')
  const rest = day.is_rest_day ?? false
  // A rest day never starts with exercises, even if the request sent some.
  return { id, name: day.name ?? '', is_rest_day: rest, exercises: rest ? [] : newRows(day.exercises ?? [], ctx), removed: [] }
}

/** POST /programs, and what a built starter plan is saved with. */
export function createProgram(id: number, request: ProgramRequest, ctx: ChangeContext): ProgramDoc {
  return {
    id,
    name: request.name,
    notes: request.notes ?? '',
    created_at: ctx.now,
    days: request.days.map((d) => newDay(d, ctx)),
    removed_days: [],
    gone_client_ids: [],
  }
}

const clientIds = (rows: { client_id?: string }[]) => rows.flatMap((r) => (r.client_id ? [r.client_id] : []))

/** PUT /programs/:id. Days are kept by id, so that their workouts keep naming them. */
export function replaceProgram<W extends RoundWorkout>(
  program: ProgramDoc, workouts: W[], request: ProgramRequest, ctx: ChangeContext,
): Changed<W> {
  const next = clone(program)
  const byId = request.day_ids_known || request.days.some((d) => d.id)
  const dropped = new Set<number>()
  const kept = new Set<number>()
  const days = request.days.map((day, i): DayDoc => {
    // An app from before day ids is matched by place.
    const have = byId ? next.days.find((d) => d.id === day.id && !kept.has(d.id)) : next.days[i]
    if (!have) return newDay(day, ctx)
    kept.add(have.id)
    const rest = day.is_rest_day ?? false
    const wasRest = have.is_rest_day
    have.is_rest_day = rest
    have.name = day.name ?? ''
    // What a rest day holds out of sight stays: this request never saw it.
    if (wasRest && rest) return have
    next.gone_client_ids.push(...clientIds(have.exercises))
    have.exercises = rest ? [] : newRows(day.exercises ?? [], ctx)
    if (rest) dropped.add(have.id)
    return have
  })
  for (const day of next.days) {
    if (kept.has(day.id)) continue
    dropped.add(day.id)
    next.gone_client_ids.push(...clientIds([...day.exercises, ...day.removed, day]))
  }
  next.name = request.name
  next.notes = request.notes ?? ''
  next.days = days
  return { program: next, workouts: dropLinks(workouts, dropped) }
}

/** Clears what was removed longer ago than Undo reaches. */
function purge<W extends RoundWorkout>(program: ProgramDoc, workouts: W[], now: string): W[] {
  // The server compares to the whole second.
  const before = Math.floor((Date.parse(now) - REMOVED_ROW_DAYS * 86_400_000) / 1000) * 1000
  const old = (r: { removed_at: string }) => Date.parse(r.removed_at) < before
  const goneDays = program.removed_days.filter(old)
  program.removed_days = program.removed_days.filter((d) => !old(d))
  for (const day of goneDays) program.gone_client_ids.push(...clientIds([...day.exercises, ...day.removed, day]))
  for (const day of [...program.days, ...program.removed_days]) {
    program.gone_client_ids.push(...clientIds(day.removed.filter(old)))
    day.removed = day.removed.filter((r) => !old(r))
  }
  return dropLinks(workouts, new Set(goneDays.map((d) => d.id)))
}

function checkRows(program: ProgramDoc): void {
  let n = program.days.length
  for (const day of program.days) {
    if (day.is_rest_day) continue
    for (const row of day.exercises) n += 1 + row.sets.length
  }
  if (n > MAX_PROGRAM_ROWS) throw phoneError(422, 'TOO_MANY_PROGRAM_ROWS', { max: MAX_PROGRAM_ROWS })
}

function dayOf(program: ProgramDoc, dayId: number): DayDoc {
  const day = program.days.find((d) => d.id === dayId)
  if (!day) throw notFound()
  return day
}

// The live rows with one removed row back among them. One restored out of turn is among the rows
// that were not there when a later one was removed, so the places of those still removed move.
function restoredOrder(live: number[], removed: { id: number; at: number; removed_at: string }[], restore: number) {
  const full = putBack(live, removed)
  const there = new Set([...live, restore])
  const present = () => full.filter((id) => there.has(id))
  const order = present()
  const places = new Map<number, number>()
  for (const r of lastRemovedFirst(removed)) {
    if (r.id === restore) continue
    there.add(r.id)
    places.set(r.id, present().indexOf(r.id))
  }
  return { order, places }
}

/** Labels the restored row and the rows it shared a superset with as one again, where that breaks no other. */
function rejoin(rows: ProgramRow[], restored: number, mates: number[]): void {
  const label = 100_000
  const back = (r: ProgramRow) => r.id === restored || mates.includes(r.id)
  if (!rows.some((r) => r.id !== restored && mates.includes(r.id))) return
  const groups = rows.map((r) => (back(r) ? label : r.superset_group))
  if (supersetsContiguous(groups)) rows.forEach((r, i) => { r.superset_group = groups[i] })
}

/** Makes the exercise's sets the list given. A waiting suggestion survives only on unchanged targets. */
function writeSets(row: ProgramRow, sets: PlannedSet[], ctx: ChangeContext): void {
  const have = row.sets
  const claimed = new Set<number>()
  const claim = (s: ProgramSet) => {
    claimed.add(s.id!)
    return s
  }
  const named = sets.map((st) => {
    const found = have.find((s) => s.id === st.id && !claimed.has(s.id!))
    return found && claim(found)
  })
  // A set with no id takes the row in its place, so a repeated request reuses what the first added.
  const taken = sets.map((_, i) => named[i] ?? (have[i] && !claimed.has(have[i].id!) ? claim(have[i]) : undefined))
  row.sets = sets.map((st, i): ProgramSet => {
    const old = taken[i]
    // Only a set named by id keeps what the list does not say.
    const said = (key: 'target_reps' | 'target_weight' | 'target_duration' | 'target_distance') =>
      st[key] ?? (named[i] ? named[i]![key] ?? 0 : 0)
    const target = {
      target_reps: said('target_reps'), target_weight: said('target_weight'),
      target_duration: said('target_duration'), target_distance: said('target_distance'),
    }
    if (!old) return { id: ctx.nextId('set'), set_number: i + 1, ...target }
    // A weight that went to kilos and back differs in the far decimals: that is no change.
    const same = Math.abs(old.target_weight - target.target_weight) < 0.01 && old.target_reps === target.target_reps
      && (old.target_duration ?? 0) === target.target_duration
      && Math.abs((old.target_distance ?? 0) - target.target_distance) < 0.01
    // A weight taken away is not filled in again; one typed ends that.
    const cleared = !(target.target_weight > 0) && (old.target_weight > 0 || old.weight_cleared)
    return {
      id: old.id, set_number: i + 1, ...target,
      ...(cleared && { weight_cleared: true }),
      ...(same && old.suggested_weight != null && { suggested_weight: old.suggested_weight }),
      ...(same && old.suggested_reps != null && { suggested_reps: old.suggested_reps }),
      ...(same && old.suggested_is_pr && { suggested_is_pr: true }),
    }
  })
}

/** A client_id gone from any of the person's programs: the server keeps one list per person. */
const isGone = (id: string, program: ProgramDoc, ctx: ChangeContext) =>
  [program, ...(ctx.others ?? []).filter((p) => p.id !== program.id)].some((p) => p.gone_client_ids.includes(id))

/** Carries out one edit on the copy, and names the days the answer must carry. */
function carryOut(
  program: ProgramDoc, edit: ProgramEdit, ctx: ChangeContext,
): number[] {
  switch (edit.type) {
    case 'updateInfo': {
      const name = edit.name == null ? undefined : trimSpace(edit.name)
      if (name === '') throw phoneError(422, 'REQUIRED', { field: 'name' })
      program.name = name ?? program.name
      program.notes = edit.notes ?? program.notes
      return []
    }
    case 'orderDays': {
      // Listed days first; the rest keep their order behind them.
      const listed = [...new Set(edit.ids)].flatMap((id) => program.days.filter((d) => d.id === id))
      program.days = [...listed, ...program.days.filter((d) => !listed.includes(d))]
      return []
    }
    case 'addDay': {
      const req = edit.data
      if (req.client_id) {
        const has = (d: DayDoc) => d.client_id === req.client_id
        const live = program.days.find(has)
        if (live) return [live.id]
        if (program.removed_days.some(has) || isGone(req.client_id, program, ctx)) return []
      }
      let source: DayDoc | undefined
      if (req.copy_of) {
        source = [program, ...(ctx.others ?? []).filter((p) => p.id !== program.id)]
          .flatMap((p) => p.days).find((d) => d.id === req.copy_of)
        if (!source) throw notFound()
      }
      const id = ctx.nextId('day')
      const rest = source ? source.is_rest_day : (req.is_rest_day ?? false)
      // Targets and labels are copied, not the waiting suggestions.
      const exercises = !source || rest ? [] : source.exercises.map((r): ProgramRow => ({
        id: ctx.nextId('exercise'), exercise_id: r.exercise_id, notes: r.notes,
        rest_seconds: r.rest_seconds, superset_group: r.superset_group,
        sets: r.sets.map((s) => ({ ...newSet(s, s.set_number, ctx), ...(s.weight_cleared && { weight_cleared: true }) })),
      }))
      const at = Math.min(req.position ?? program.days.length, program.days.length)
      program.days.splice(at, 0, {
        id, name: req.name || source?.name || '', is_rest_day: rest,
        ...(req.client_id && { client_id: req.client_id }), exercises, removed: [],
      })
      checkRows(program)
      return [id]
    }
    case 'updateDay': {
      const day = dayOf(program, edit.dayId)
      day.name = edit.name ?? day.name
      // A rest day keeps its exercises and its workouts' links, to give them back.
      day.is_rest_day = edit.is_rest_day ?? day.is_rest_day
      checkRows(program)
      return [day.id]
    }
    case 'removeDay': {
      const at = program.days.findIndex((d) => d.id === edit.dayId)
      if (at >= 0) {
        const [day] = program.days.splice(at, 1)
        program.removed_days.push({ ...day, removed_at: ctx.now, at })
      }
      return []
    }
    case 'restoreDay': {
      const gone = program.removed_days.find((d) => d.id === edit.dayId)
      if (!gone) return [dayOf(program, edit.dayId).id]
      const { order, places } = restoredOrder(program.days.map((d) => d.id), program.removed_days, edit.dayId)
      const { removed_at: _, at: __, ...day } = gone
      program.removed_days = program.removed_days.filter((d) => d !== gone)
      for (const d of program.removed_days) d.at = places.get(d.id)!
      program.days = order.map((id) => (id === day.id ? day : dayOf(program, id)))
      return [day.id]
    }
    case 'addExercises': {
      const day = dayOf(program, edit.dayId)
      if (day.is_rest_day) throw phoneError(422, 'VALIDATION_FAILED')
      const rows = day.exercises
      let at = rows.length
      const position = edit.data.position
      if (position != null && position < at) {
        at = position
        // Not into the middle of a superset.
        while (at > 0 && at < rows.length && rows[at].superset_group != null
          && rows[at - 1].superset_group === rows[at].superset_group) at++
      }
      for (const ex of edit.data.exercises) {
        const used = ex.client_id && (isGone(ex.client_id, program, ctx)
          || [...program.days, ...program.removed_days]
            .some((d) => [...d.exercises, ...d.removed].some((r) => r.client_id === ex.client_id)))
        if (used) continue
        rows.splice(at++, 0, {
          id: ctx.nextId('exercise'), exercise_id: ex.exercise_id, notes: ex.notes ?? '',
          rest_seconds: ex.rest_seconds ?? 90, superset_group: null,
          ...(ex.client_id && { client_id: ex.client_id }),
          sets: (ex.sets ?? []).map((s, i) => newSet(s, i + 1, ctx)),
        })
      }
      numberGroups(rows)
      checkRows(program)
      return [day.id]
    }
    case 'updateExercise': {
      const day = dayOf(program, edit.dayId)
      const row = day.exercises.find((r) => r.id === edit.rowId)
      if (!row) throw notFound()
      const { exercise_id, notes, rest_seconds } = edit.data
      let sets = edit.data.sets
      const swapped = exercise_id != null && exercise_id !== row.exercise_id
      if (swapped) {
        if (!sets) {
          if (ctx.trackingType(row.exercise_id) !== ctx.trackingType(exercise_id)) {
            throw phoneError(422, 'REQUIRED', { field: 'sets' })
          }
          sets = row.sets.map(({ id: _, ...targets }) => targets)
        }
        // New rows: a workout under way holds the old ids, and what it logs for the old exercise
        // must not become a suggestion for the new one.
        row.sets = []
      }
      row.exercise_id = exercise_id ?? row.exercise_id
      row.notes = notes ?? row.notes
      row.rest_seconds = rest_seconds ?? row.rest_seconds
      if (!sets) return [day.id]
      writeSets(row, sets, ctx)
      checkRows(program)
      return [day.id]
    }
    case 'removeExercise': {
      const day = dayOf(program, edit.dayId)
      const at = day.exercises.findIndex((r) => r.id === edit.rowId)
      if (at < 0) return [day.id]
      const [row] = day.exercises.splice(at, 1)
      const mates = row.superset_group == null ? []
        : day.exercises.filter((r) => r.superset_group === row.superset_group).map((r) => r.id)
      day.removed.push({ ...row, removed_at: ctx.now, at, removed_with: mates })
      numberGroups(day.exercises)
      return [day.id]
    }
    case 'restoreExercise': {
      const day = dayOf(program, edit.dayId)
      const gone = day.removed.find((r) => r.id === edit.rowId)
      if (!gone) {
        if (!day.exercises.some((r) => r.id === edit.rowId)) throw notFound()
        return [day.id]
      }
      const { order, places } = restoredOrder(day.exercises.map((r) => r.id), day.removed, edit.rowId)
      const { removed_at: _, at: __, removed_with, ...row } = gone
      const back: ProgramRow = { ...row, superset_group: null }
      day.removed = day.removed.filter((r) => r !== gone)
      for (const r of day.removed) r.at = places.get(r.id)!
      day.exercises = order.map((id) => (id === back.id ? back : day.exercises.find((r) => r.id === id)!))
      rejoin(day.exercises, back.id, removed_with)
      numberGroups(day.exercises)
      return [day.id]
    }
    case 'orderExercises': {
      const day = dayOf(program, edit.dayId)
      const listed: ProgramRow[] = []
      const touched = new Set<number>() // stored labels a listed row had
      for (const item of edit.exercises) {
        const row = day.exercises.find((r) => r.id === item.id)
        if (!row || listed.some((r) => r.id === row.id)) continue
        if (row.superset_group != null) touched.add(row.superset_group)
        listed.push({ ...row, superset_group: item.superset_group ?? null })
      }
      const rest = day.exercises.filter((r) => !listed.some((l) => l.id === r.id)).map((r): ProgramRow => (
        // A superset the request knows nothing of (it came from an older page) stays apart.
        r.superset_group != null && !touched.has(r.superset_group)
          ? { ...r, superset_group: r.superset_group + 10_000 } : r))
      const rows = [...listed, ...rest]
      if (!supersetsContiguous(rows.map((r) => r.superset_group))) throw phoneError(422, 'SUPERSET_NOT_CONTIGUOUS')
      numberGroups(rows)
      day.exercises = rows
      return [day.id]
    }
  }
}

/** One of the one-part requests (PATCH, POST, PUT and DELETE under /programs/:id). */
export function changeProgram<W extends RoundWorkout>(
  program: ProgramDoc, workouts: W[], edit: ProgramEdit, ctx: ChangeContext,
): Changed<W> & { changedDayIds: number[] } {
  const next = clone(program)
  const linked = purge(next, workouts, ctx.now)
  const changedDayIds = carryOut(next, edit, ctx)
  return { program: next, workouts: linked, changedDayIds }
}

/** What a one-part request answers: the round as it stands and only the changed days. */
export function programChangeAnswer(
  program: ProgramDoc, workouts: RoundWorkout[], changedDayIds: number[], exerciseOf: (id: number) => Exercise,
): ProgramChange {
  return {
    program_id: program.id,
    name: program.name,
    notes: program.notes,
    ...programRound(program, workouts),
    day_ids: program.days.map((d) => d.id),
    days: program.days.flatMap((d, i) => (changedDayIds.includes(d.id) ? [dayView(d, program.id, i, exerciseOf)] : [])),
  }
}
