import { outboxVerdict } from '../client'
import type {
  PlannedSet, Program, ProgramChange, ProgramDay, ProgramExercise, ProgramSet, UpdateProgramExerciseRequest, Workout,
} from '../types'
import { normaliseSupersets } from './supersets'
import { EditError, rowKeys, whileSaving, type Named } from './rowKeys'
import { uuidV4 } from './uuid'

// A program changed one part at a time. Rows are named by a `key` that outlives their ids: a row
// just added has none yet, and a server with only the whole-program save gives every exercise a
// new one. Weights are stored pounds.

export type EditTarget = ProgramSet & { key: string }
export type EditRow = Omit<ProgramExercise, 'sets'> & { key: string; sets: EditTarget[] }
export type EditDay = Omit<ProgramDay, 'exercises'> & { key: string; exercises: EditRow[] }
export type EditableProgram = Omit<Program, 'days'> & { days: EditDay[] }

export type RowPatch = Partial<Pick<EditRow, 'exercise_id' | 'exercise' | 'notes' | 'rest_seconds' | 'sets'>>

type Target = (typeof TARGETS)[number]

/** What was done to an exercise's sets, by set: never the list, which another device may have changed. */
export interface SetsDelta {
  edit: Record<string, Partial<Record<Target, number>>>
  add: { at: number; set: EditTarget }[]
  remove: string[]
}

export type ProgramOp =
  | { t: 'info'; patch: { name?: string; notes?: string } }
  /** `patch.sets` is a swap's new list; every other change of sets is `sets`. */
  | { t: 'row'; day: string; row: string; patch: RowPatch; sets?: SetsDelta }
  /** `rows` carry their keys, which are also the client_ids they are sent under. `at`: where, else last. */
  | { t: 'addRows'; day: string; rows: EditRow[]; at?: number }
  | { t: 'removeRows'; day: string; rows: string[] }
  /** `groups` gives back the superset labels a removal took from the neighbours. */
  | { t: 'restoreRow'; day: string; row: EditRow; at: number; groups: Record<string, number | null> }
  /** The exercises in their order, each with its superset. */
  | { t: 'order'; day: string; rows: { key: string; group: number | null }[] }
  /** A day and what it holds, a copy's included: every row carries the client_id it is sent under. */
  /** `copyOf`: the day it copies, for the server to copy in one request. */
  | { t: 'addDay'; day: EditDay; at: number; copyOf?: number }
  /** `rows` are what a day had before it became a rest day: the whole-program save has to send them again. */
  | { t: 'day'; day: string; patch: { name?: string; is_rest_day?: boolean }; rows?: EditRow[] }
  | { t: 'removeDay'; day: string }
  | { t: 'restoreDay'; day: EditDay; at: number }
  | { t: 'dayOrder'; days: string[] }
  /** Waiting new weights, by the key of their set. */
  | { t: 'resolve'; accept: string[]; dismiss: string[] }

const allRows = (days: EditDay[]): [string, Named][] => days.flatMap((d) => [
  ['d', d] as [string, Named],
  ...d.exercises.flatMap((r) => [['r', r] as [string, Named], ...r.sets.map((s) => ['s', s] as [string, Named])]),
])

function editDay(day: ProgramDay, key: ReturnType<typeof rowKeys>): EditDay {
  return {
    ...day,
    key: key('d', day),
    exercises: (day.exercises ?? []).map((ex) => ({ ...ex, key: key('r', ex), sets: (ex.sets ?? []).map((s) => ({ ...s, key: key('s', s) })) })),
  }
}

export function editableProgram(program: Program, held?: EditableProgram): EditableProgram {
  const key = rowKeys(held ? allRows(held.days) : [])
  return { ...program, days: (program.days ?? []).map((d) => editDay(d, key)) }
}

// The answer to a save of the whole of `sent`: the same rows in the same places, under new ids.
function answered(program: Program, sent: EditableProgram): EditableProgram {
  const read = editableProgram(program, sent)
  return {
    ...read,
    days: read.days.map((d, i) => ({
      ...d,
      key: sent.days[i]?.key ?? d.key,
      exercises: d.exercises.map((r, j) => {
        const was = sent.days[i]?.exercises[j]
        return { ...r, key: was?.key ?? r.key, sets: r.sets.map((s, k) => ({ ...s, key: was?.sets[k]?.key ?? s.key })) }
      }),
    })),
  }
}

/** A day to add that holds what `from` holds, every row new. */
export function freshDay(from: Partial<Pick<ProgramDay, 'name' | 'is_rest_day'>> & { exercises?: ProgramDay['exercises'] | EditRow[] }, at: number): EditDay {
  const key = uuidV4()
  return {
    key, client_id: key, order_index: at, is_rest_day: from.is_rest_day ?? false, name: from.name ?? '',
    exercises: (from.exercises ?? []).map(freshRow),
  }
}

function freshRow(row: ProgramDay['exercises'][number] | EditRow): EditRow {
  const { id: _id, client_id: _client, program_day_id: _day, ...rest } = row
  const key = uuidV4()
  return {
    ...rest,
    key,
    client_id: key,
    sets: (row.sets ?? []).map((s) => {
      const { id: _set, suggested_reps: _reps, suggested_weight: _weight, suggested_is_pr: _pr, ...set } = s as EditTarget
      return { ...set, key: uuidV4() }
    }),
  }
}

const order = (days: EditDay[]): EditDay[] => days.map((d, i) => (d.order_index === i ? d : { ...d, order_index: i }))

const onDay = (p: EditableProgram, key: string, fn: (d: EditDay) => EditDay): EditableProgram => ({
  ...p,
  days: p.days.map((d) => (d.key === key ? fn(d) : d)),
})

const onRows = (p: EditableProgram, key: string, fn: (rows: EditRow[]) => EditRow[]): EditableProgram =>
  onDay(p, key, (d) => ({ ...d, exercises: fn(d.exercises) }))

const inOrder = <T extends { key: string }>(items: T[], keys: string[]): T[] => {
  const at = new Map(items.map((i) => [i.key, i]))
  const named = keys.flatMap((k) => (at.has(k) ? [at.get(k)!] : []))
  return [...named, ...items.filter((i) => !keys.includes(i.key))]
}

const insert = <T extends { key: string }>(items: T[], at: number, item: T): T[] =>
  (items.some((i) => i.key === item.key) ? items : [...items.slice(0, at), item, ...items.slice(at)])

const withoutOffer = (s: EditTarget): EditTarget => ({ ...s, suggested_reps: undefined, suggested_weight: undefined, suggested_is_pr: undefined })

const TARGETS = ['target_reps', 'target_weight', 'target_duration', 'target_distance'] as const

const sameTargets = (a: ProgramSet, b: ProgramSet): boolean => TARGETS.every((f) => (a[f] ?? 0) === (b[f] ?? 0))

/** From the sets as they were when a change began to what was made of them; null for no change. */
export function setsDelta(was: EditTarget[], next: EditTarget[]): SetsDelta | null {
  const delta: SetsDelta = { edit: {}, add: [], remove: was.filter((s) => !next.some((n) => n.key === s.key)).map((s) => s.key) }
  next.forEach((set, at) => {
    const old = was.find((s) => s.key === set.key)
    if (!old) { delta.add.push({ at, set }); return }
    const changed = TARGETS.filter((f) => (set[f] ?? 0) !== (old[f] ?? 0))
    if (changed.length) delta.edit[set.key] = Object.fromEntries(changed.map((f) => [f, set[f] ?? 0]))
  })
  return delta.add.length || delta.remove.length || Object.keys(delta.edit).length ? delta : null
}

function applySets(sets: EditTarget[], delta: SetsDelta): EditTarget[] {
  const out = sets.filter((s) => !delta.remove.includes(s.key)).map((s) => {
    const next = { ...s, ...delta.edit[s.key] }
    return sameTargets(s, next) ? s : withoutOffer(next)
  })
  for (const { at, set } of delta.add) if (!out.some((s) => s.key === set.key)) out.splice(at, 0, set)
  return out
}

export function applyProgramOp(p: EditableProgram, op: ProgramOp): EditableProgram {
  switch (op.t) {
    case 'info': return { ...p, ...op.patch }
    case 'row': return onRows(p, op.day, (rows) => rows.map((r) => {
      if (r.key !== op.row) return r
      // A set whose target changes loses its waiting weight, as on the server.
      const sets = op.sets ? applySets(r.sets, op.sets) : op.patch.sets
      return { ...r, ...op.patch, ...(sets ? { sets: sets.map((s, i) => ({ ...s, set_number: i + 1 })) } : {}) }
    }))
    case 'addRows': return onRows(p, op.day, (rows) => {
      const more = op.rows.filter((n) => !rows.some((r) => r.key === n.key))
      const at = op.at ?? rows.length
      return [...rows.slice(0, at), ...more, ...rows.slice(at)]
    })
    case 'removeRows': return onRows(p, op.day, (rows) => normaliseSupersets(rows.filter((r) => !op.rows.includes(r.key))))
    case 'restoreRow': return onRows(p, op.day, (rows) =>
      insert(rows, op.at, op.row).map((r) => (r.key in op.groups ? { ...r, superset_group: op.groups[r.key] } : r)))
    case 'order': return onRows(p, op.day, (rows) => {
      const groups = new Map(op.rows.map((r) => [r.key, r.group]))
      return inOrder(rows, op.rows.map((r) => r.key)).map((r) => (groups.has(r.key) ? { ...r, superset_group: groups.get(r.key) } : r))
    })
    case 'addDay': return { ...p, days: order(insert(p.days, op.at, op.day)) }
    case 'day': return onDay(p, op.day, (d) => ({
      ...d,
      ...op.patch,
      // A rest day shows nothing.
      exercises: op.patch.is_rest_day ? [] : op.rows ?? d.exercises,
    }))
    case 'removeDay': return { ...p, days: order(p.days.filter((d) => d.key !== op.day)) }
    case 'restoreDay': return { ...p, days: order(insert(p.days, op.at, op.day)) }
    case 'dayOrder': return { ...p, days: order(inOrder(p.days, op.days)) }
    case 'resolve': return {
      ...p,
      days: p.days.map((d) => ({
        ...d,
        exercises: d.exercises.map((r) => ({
          ...r,
          sets: r.sets.map((s) => {
            if (s.suggested_reps == null) return s
            if (op.accept.includes(s.key)) return withoutOffer({ ...s, target_reps: s.suggested_reps, target_weight: s.suggested_weight ?? s.target_weight })
            return op.dismiss.includes(s.key) ? withoutOffer(s) : s
          }),
        })),
      })),
    }
  }
}

/** Whether `next` changes what `was` did. */
export const sameProgramRow = (was: ProgramOp, next: ProgramOp): boolean => {
  const at = (op: ProgramOp): string => {
    switch (op.t) {
      case 'info': return 'info'
      case 'row': return `${op.day}:${op.row}`
      case 'restoreRow': return `${op.day}:${op.row.key}`
      case 'removeRows': return `${op.day}:${op.rows.join()}`
      case 'addRows': return `${op.day}:${op.rows.map((r) => r.key).join()}`
      case 'order': return `${op.day}:order`
      case 'addDay': case 'restoreDay': return op.day.key
      case 'day': case 'removeDay': return op.day
      case 'dayOrder': return 'days'
      case 'resolve': return [...op.accept, ...op.dismiss].join()
    }
  }
  return at(was) === at(next)
}

/** What takes a change back; null when nothing does (a waiting weight is gone once answered). */
export function undoOfProgramOp(p: EditableProgram, op: ProgramOp): ProgramOp | null {
  const day = 'day' in op && typeof op.day === 'string' ? p.days.find((d) => d.key === op.day) : undefined
  switch (op.t) {
    case 'info': return { t: 'info', patch: { ...(op.patch.name !== undefined ? { name: p.name } : {}), ...(op.patch.notes !== undefined ? { notes: p.notes ?? '' } : {}) } }
    case 'row': {
      const row = day?.exercises.find((r) => r.key === op.row)
      if (!row) return null
      const patch: RowPatch = {}
      for (const field of Object.keys(op.patch) as (keyof RowPatch)[]) Object.assign(patch, { [field]: row[field] })
      // A swap can rewrite the sets, so they come back with it.
      if (op.patch.exercise_id !== undefined) patch.sets = row.sets
      // A set taken out comes back as a new one: its old id is gone with it.
      const sets = op.sets && setsDelta(applySets(row.sets, op.sets), row.sets.map((s) => {
        if (!op.sets!.remove.includes(s.key)) return s
        const { id: _id, ...again } = withoutOffer(s)
        return { ...again, key: uuidV4() }
      }))
      return { t: 'row', day: op.day, row: op.row, patch, ...(sets ? { sets } : {}) }
    }
    case 'addRows': return { t: 'removeRows', day: op.day, rows: op.rows.map((r) => r.key) }
    case 'removeRows': {
      // One at a time is all the page takes out.
      const at = day?.exercises.findIndex((r) => r.key === op.rows[0]) ?? -1
      if (!day || at < 0) return null
      const row = day.exercises[at]
      if (row.id == null) return { t: 'addRows', day: op.day, rows: [freshRow(row)], at }
      return { t: 'restoreRow', day: op.day, row, at, groups: Object.fromEntries(day.exercises.map((r) => [r.key, r.superset_group ?? null])) }
    }
    case 'order': return day ? { t: 'order', day: op.day, rows: day.exercises.map((r) => ({ key: r.key, group: r.superset_group ?? null })) } : null
    case 'addDay': return { t: 'removeDay', day: op.day.key }
    case 'day': {
      if (!day) return null
      return {
        t: 'day',
        day: op.day,
        patch: { ...(op.patch.name !== undefined ? { name: day.name ?? '' } : {}), ...(op.patch.is_rest_day !== undefined ? { is_rest_day: day.is_rest_day } : {}) },
        ...(op.patch.is_rest_day ? { rows: day.exercises } : {}),
      }
    }
    case 'removeDay': {
      const at = p.days.findIndex((d) => d.key === op.day)
      if (at < 0) return null
      return p.days[at].id == null ? { t: 'addDay', day: freshDay(p.days[at], at), at } : { t: 'restoreDay', day: p.days[at], at }
    }
    case 'dayOrder': return { t: 'dayOrder', days: p.days.map((d) => d.key) }
    default: return null
  }
}

const planned = (s: ProgramSet): PlannedSet => ({
  target_reps: s.target_reps, target_weight: s.target_weight, target_duration: s.target_duration ?? 0, target_distance: s.target_distance ?? 0,
})

const named = () => {
  const key = uuidV4()
  return { key, client_id: key }
}

/** A finished workout as a day of a program: its working sets are the targets. */
export function dayOfWorkout(workout: Pick<Workout, 'name' | 'exercises'>): EditDay {
  const key = uuidV4()
  return {
    key,
    client_id: key,
    order_index: 0,
    is_rest_day: false,
    name: workout.name,
    exercises: (workout.exercises ?? []).map((ex) => ({
      ...named(),
      exercise_id: ex.exercise_id,
      exercise: ex.exercise!,
      notes: ex.notes ?? '',
      rest_seconds: ex.rest_seconds,
      superset_group: ex.superset_group ?? null,
      sets: (ex.sets ?? []).filter((s) => !s.is_warmup).map((s, i) => ({
        key: uuidV4(), set_number: i + 1, target_reps: s.reps, target_weight: s.weight, target_duration: s.duration ?? 0, target_distance: s.distance ?? 0,
      })),
    })),
  }
}

/** The whole program as POST and PUT /programs take it. */
export function programRequest(p: EditableProgram) {
  return {
    name: p.name,
    notes: p.notes ?? '',
    day_ids_known: true,
    days: p.days.map((d, i) => ({
      id: d.id,
      order_index: i,
      is_rest_day: d.is_rest_day,
      name: d.name ?? '',
      exercises: d.exercises.map((ex) => ({
        exercise_id: ex.exercise_id,
        notes: ex.notes ?? '',
        rest_seconds: ex.rest_seconds ?? 0,
        superset_group: ex.superset_group ?? null,
        sets: ex.sets.map((s, j) => ({ set_number: j + 1, ...planned(s) })),
      })),
    })),
  }
}

export interface ProgramEditApi {
  get: (id: number) => Promise<Program>
  update: (id: number, data: unknown) => Promise<Program>
  updateInfo: (id: number, data: { name?: string; notes?: string }) => Promise<ProgramChange>
  orderDays: (id: number, ids: number[]) => Promise<ProgramChange>
  addDay: (id: number, data: { client_id?: string; name?: string; is_rest_day?: boolean; position?: number; copy_of?: number }) => Promise<ProgramChange>
  updateDay: (id: number, dayId: number, data: { name?: string; is_rest_day?: boolean }) => Promise<ProgramChange>
  removeDay: (id: number, dayId: number) => Promise<ProgramChange>
  restoreDay: (id: number, dayId: number) => Promise<ProgramChange>
  addExercises: (id: number, dayId: number, data: { position?: number; exercises: { client_id?: string; exercise_id: number; notes?: string; rest_seconds?: number; sets?: PlannedSet[] }[] }) => Promise<ProgramChange>
  updateExercise: (id: number, dayId: number, rowId: number, data: UpdateProgramExerciseRequest) => Promise<ProgramChange>
  removeExercise: (id: number, dayId: number, rowId: number) => Promise<ProgramChange>
  restoreExercise: (id: number, dayId: number, rowId: number) => Promise<ProgramChange>
  orderExercises: (id: number, dayId: number, rows: { id: number; superset_group: number | null }[]) => Promise<ProgramChange>
  resolveSuggestions: (id: number, data: { accept: number[]; dismiss: number[] }) => Promise<Program>
}

const newRowRequest = (r: EditRow) => ({
  client_id: r.key, exercise_id: r.exercise_id, notes: r.notes ?? '', rest_seconds: r.rest_seconds, sets: r.sets.map(planned),
})

// An answer names only the days it changed. `sent` is the program as it should now read.
function merge(sent: EditableProgram, confirmed: EditableProgram, c: ProgramChange): EditableProgram {
  const key = rowKeys([...allRows(confirmed.days), ...allRows(sent.days)])
  const days = c.day_ids.flatMap((id) => {
    const changed = c.days.find((d) => d.id === id)
    if (changed) return [editDay(changed, key)]
    const held = confirmed.days.find((d) => d.id === id)
    return held ? [held] : []
  })
  return { ...confirmed, name: c.name, notes: c.notes, current_day_index: c.current_day_index, done_day_ids: c.done_day_ids, days }
}

// Whether what a change is about is still there. A removal of what is gone has nothing left to do.
function lacks(p: EditableProgram, op: ProgramOp): boolean {
  if (op.t !== 'row' && op.t !== 'day' && op.t !== 'addRows' && op.t !== 'restoreRow' && op.t !== 'order') return false
  const day = p.days.find((d) => d.key === op.day)
  if (op.t !== 'row') return !day
  const row = day?.exercises.find((r) => r.key === op.row)
  return !row || Object.keys(op.sets?.edit ?? {}).some((key) => !row.sets.some((s) => s.key === key))
}

// A set added here whose answer was lost is on the server already: one that was not known before and
// asks for the same is taken for it, not added twice.
function claimAdded(now: EditableProgram, known: EditableProgram, op: ProgramOp): EditableProgram {
  if (op.t !== 'row' || !op.sets?.add.length) return now
  const ids = new Set(known.days.flatMap((d) => d.exercises).flatMap((r) => r.sets).map((s) => s.id))
  return onRows(now, op.day, (rows) => rows.map((r) => {
    if (r.key !== op.row) return r
    const sets = [...r.sets]
    for (const { set } of op.sets!.add) {
      if (sets.some((s) => s.key === set.key)) continue
      const at = sets.findIndex((s) => s.id != null && !ids.has(s.id) && sameTargets(s, set))
      if (at >= 0) sets[at] = { ...sets[at], key: set.key }
    }
    return { ...r, sets }
  }))
}

// What a set sends: a set the server has keeps every target not named, and with it its waiting weight.
function setRequest(set: EditTarget, was: EditTarget | undefined): PlannedSet {
  if (was?.id == null) return planned(set)
  const out: PlannedSet = { id: was.id }
  for (const f of TARGETS) if ((set[f] ?? 0) !== (was[f] ?? 0)) out[f] = set[f] ?? 0
  return out
}

/**
 * One change sent, answering the server's copy. Without the one-part requests (`parts` false) the
 * program is read first, the change made to what it holds now, and the whole of it saved.
 */
export async function sendProgramOp(api: ProgramEditApi, confirmed: EditableProgram, op: ProgramOp, parts: boolean): Promise<EditableProgram> {
  const id = confirmed.id
  const whole = !parts && op.t !== 'resolve'
  // The server takes a list of sets whole, so a change of sets is made on the list it holds now.
  let now = whole || (op.t === 'row' && op.sets) ? editableProgram(await api.get(id), confirmed) : confirmed
  now = claimAdded(now, confirmed, op)
  if (lacks(now, op)) throw new EditError('row')
  const after = applyProgramOp(now, op)
  if (whole) return answered(await whileSaving(api.update(id, programRequest(after))), after)

  const day = 'day' in op && typeof op.day === 'string' ? now.days.find((d) => d.key === op.day) : undefined
  const answer = (c: ProgramChange) => merge(after, now, c)
  switch (op.t) {
    case 'resolve': {
      const ids = (keys: string[]) => now.days.flatMap((d) => d.exercises).flatMap((r) => r.sets)
        .filter((s) => keys.includes(s.key) && s.id != null && s.suggested_reps != null).map((s) => s.id!)
      const data = { accept: ids(op.accept), dismiss: ids(op.dismiss) }
      // Answered already.
      if (!data.accept.length && !data.dismiss.length) return now
      return editableProgram(await api.resolveSuggestions(id, data), now)
    }
    case 'info': return answer(await api.updateInfo(id, op.patch))
    case 'dayOrder': return answer(await api.orderDays(id, inOrder(now.days, op.days).flatMap((d) => (d.id != null ? [d.id] : []))))
    case 'addDay': {
      const added = await api.addDay(id, {
        client_id: op.day.key, name: op.day.name || undefined, is_rest_day: op.day.is_rest_day, position: op.at,
        ...(op.copyOf != null ? { copy_of: op.copyOf } : {}),
      })
      let next = answer(added)
      if (op.copyOf != null || !op.day.exercises.length || op.day.is_rest_day) return next
      // An id already used adds nothing and names no day: it is read.
      const made = next.days.find((d) => d.key === op.day.key) ?? (next = editableProgram(await api.get(id), next)).days.find((d) => d.key === op.day.key)
      if (made?.id == null) throw new EditError('row')
      try {
        next = merge(after, next, await api.addExercises(id, made.id, { exercises: op.day.exercises.map(newRowRequest) }))
        const rows = next.days.find((d) => d.id === made.id)?.exercises ?? []
        const groups = new Map(op.day.exercises.map((r) => [r.key, r.superset_group ?? null]))
        if (rows.every((r) => (r.superset_group ?? null) === (groups.get(r.key) ?? null))) return next
        return merge(after, next, await api.orderExercises(id, made.id, rows.map((r) => ({ id: r.id!, superset_group: groups.get(r.key) ?? null }))))
      } catch (err) {
        // Refused, not merely unheard: an empty day of that name would stand for nothing.
        if (outboxVerdict(err) === 'rejected') await api.removeDay(id, made.id).catch(() => {})
        throw err
      }
    }
    case 'day': return answer(await api.updateDay(id, day!.id!, op.patch))
    case 'removeDay': return day?.id == null ? now : answer(await api.removeDay(id, day.id))
    case 'restoreDay': return answer(await api.restoreDay(id, op.day.id!))
    case 'addRows': return answer(await api.addExercises(id, day!.id!, { ...(op.at != null ? { position: op.at } : {}), exercises: op.rows.map(newRowRequest) }))
    case 'removeRows': {
      let next = now
      for (const key of op.rows) {
        const row = day?.exercises.find((r) => r.key === key)
        if (row?.id != null) next = merge(after, next, await api.removeExercise(id, day!.id!, row.id))
      }
      return next
    }
    case 'restoreRow': {
      const restored = merge(after, now, await api.restoreExercise(id, day!.id!, op.row.id!))
      // The neighbours' superset labels were taken by the removal.
      const rows = restored.days.find((d) => d.id === day!.id)?.exercises ?? []
      if (rows.every((r) => !(r.key in op.groups) || (r.superset_group ?? null) === op.groups[r.key])) return restored
      return merge(after, restored, await api.orderExercises(id, day!.id!, rows.flatMap((r) => (r.id != null ? [{ id: r.id, superset_group: r.key in op.groups ? op.groups[r.key] : r.superset_group ?? null }] : []))))
    }
    case 'order': {
      const rows = after.days.find((d) => d.key === op.day)!.exercises
      return answer(await api.orderExercises(id, day!.id!, rows.flatMap((r) => (r.id != null ? [{ id: r.id, superset_group: r.superset_group ?? null }] : []))))
    }
    case 'row': {
      const row = day!.exercises.find((r) => r.key === op.row)!
      const { exercise: _exercise, sets, ...fields } = op.patch
      const data: UpdateProgramExerciseRequest = { ...fields }
      const next = after.days.find((d) => d.key === op.day)!.exercises.find((r) => r.key === op.row)!
      // A swap gives the row new sets, so none of the old ids are named.
      if (sets || op.sets) data.sets = next.sets.map((s) => setRequest(s, op.patch.exercise_id === undefined ? row.sets.find((o) => o.key === s.key) : undefined))
      const merged = answer(await api.updateExercise(id, day!.id!, row.id!, data))
      if (!data.sets) return merged
      // The answer to this row's whole list of sets: in the order sent, a new one under its name.
      return onRows(merged, op.day, (rows) => rows.map((r) => (r.key === op.row ? { ...r, sets: r.sets.map((s, i) => ({ ...s, key: next.sets[i]?.key ?? s.key })) } : r)))
    }
  }
}
