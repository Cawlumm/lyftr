import type {
  PlannedSet, Program, ProgramChange, ProgramDay, ProgramExercise, ProgramSet, UpdateProgramExerciseRequest, Workout,
} from '../types'
import { normaliseSupersets } from './supersets'
import { EditError, rowNames } from './edits'
import { uuidV4 } from './uuid'

// A program changed. `ProgramOp` is anything a person does on its page, on rows named by `key`;
// `ProgramField` is the part of it that may wait without signal: this field of this id is now this.
// Everything else is made on the program as just read, and never kept. Weights are stored pounds.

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
  /** A new day; with `copyOf`, `day` shows what the server's copy of that day will hold. */
  | { t: 'addDay'; day: EditDay; at: number; copyOf?: number }
  /** `rows` are what a day had before it became a rest day: the whole-program save has to send them again. */
  | { t: 'day'; day: string; patch: { name?: string; is_rest_day?: boolean }; rows?: EditRow[] }
  | { t: 'removeDay'; day: string }
  | { t: 'restoreDay'; day: EditDay; at: number }
  | { t: 'dayOrder'; days: string[] }
  /** Waiting new weights, by the key of their set. */
  | { t: 'resolve'; accept: string[]; dismiss: string[] }

type Names = ReturnType<typeof rowNames>

const heldNames = (days: EditDay[] = []) => rowNames(days.flatMap((d) => [
  ['d', d] as const,
  ...d.exercises.flatMap((r) => [['r', r] as const, ...r.sets.map((s) => ['s', s] as const)]),
]))

const editDay = (day: ProgramDay, name: Names): EditDay => ({
  ...day,
  key: name('d', day),
  exercises: (day.exercises ?? []).map((ex) => ({ ...ex, key: name('r', ex), sets: (ex.sets ?? []).map((s) => ({ ...s, key: name('s', s) })) })),
})

/** `held`: the copy already open, whose names for rows (by id) are kept. */
export const editableProgram = (program: Program, held?: EditableProgram): EditableProgram => {
  const name = heldNames(held?.days)
  return { ...program, days: (program.days ?? []).map((d) => editDay(d, name)) }
}

// The answer to our own save of the whole of `sent`: its rows come back in the order sent, under new
// ids, so there and only there a name is carried over by place.
function byPlace(program: Program, sent: EditableProgram): EditableProgram {
  const read = editableProgram(program)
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
      return at < 0 ? null : { t: 'restoreDay', day: p.days[at], at }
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

/** A new program with one day and nothing in it. */
export const emptyProgram = (name: string): EditableProgram => ({
  id: 0, name, notes: '', created_at: '', current_day_index: 0,
  days: [{ key: 'first', order_index: 0, is_rest_day: false, name: '', exercises: [] }],
})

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

// An answer names only the days it changed.
function merge(before: EditableProgram, c: ProgramChange): EditableProgram {
  const name = heldNames(before.days)
  const days = c.day_ids.flatMap((id) => {
    const changed = c.days.find((d) => d.id === id)
    if (changed) return [editDay(changed, name)]
    const held = before.days.find((d) => d.id === id)
    return held ? [held] : []
  })
  return { ...before, name: c.name, notes: c.notes, current_day_index: c.current_day_index, done_day_ids: c.done_day_ids, days }
}

// What a set sends: a set the server has keeps every target not named, and with it its waiting weight.
function setRequest(set: EditTarget, was: EditTarget | undefined): PlannedSet {
  if (was?.id == null) return planned(set)
  const out: PlannedSet = { id: was.id }
  for (const f of TARGETS) if ((set[f] ?? 0) !== (was[f] ?? 0)) out[f] = set[f] ?? 0
  return out
}

// ---- what may wait without signal

export type ProgramField =
  | { t: 'info'; patch: { name?: string; notes?: string } }
  | { t: 'day'; day: number; patch: { name: string } }
  | { t: 'row'; day: number; row: number; patch: { notes?: string; rest_seconds?: number } }
  | { t: 'set'; day: number; row: number; set: number; patch: Partial<Record<Target, number>> }

/** An op as the field changes that may wait, and what is left of it, which needs signal. */
export function splitProgramOp(p: EditableProgram, op: ProgramOp): { fields: ProgramField[]; rest: ProgramOp | null } {
  const none = { fields: [], rest: op }
  if (op.t === 'info') return { fields: [op], rest: null }
  if (op.t === 'day') {
    const id = p.days.find((d) => d.key === op.day)?.id
    return id != null && op.patch.name !== undefined && op.patch.is_rest_day === undefined ? { fields: [{ t: 'day', day: id, patch: { name: op.patch.name } }], rest: null } : none
  }
  if (op.t !== 'row' || op.patch.exercise_id !== undefined) return none
  const day = p.days.find((d) => d.key === op.day)
  const row = day?.exercises.find((r) => r.key === op.row)
  if (day?.id == null || row?.id == null) return none
  const at = { day: day.id, row: row.id }
  const fields: ProgramField[] = Object.keys(op.patch).length ? [{ t: 'row', ...at, patch: op.patch as { notes?: string; rest_seconds?: number } }] : []
  const edit: SetsDelta['edit'] = {}
  for (const [key, patch] of Object.entries(op.sets?.edit ?? {})) {
    const set = row.sets.find((s) => s.key === key)?.id
    if (set != null) fields.push({ t: 'set', ...at, set, patch })
    else edit[key] = patch
  }
  const listed = op.sets && (op.sets.add.length || op.sets.remove.length || Object.keys(edit).length)
  return { fields, rest: listed ? { t: 'row', day: op.day, row: op.row, patch: {}, sets: { ...op.sets!, edit } } : null }
}

const onDayId = (p: EditableProgram, id: number, fn: (d: EditDay) => EditDay): EditableProgram => ({ ...p, days: p.days.map((d) => (d.id === id ? fn(d) : d)) })
const onRowId = (p: EditableProgram, day: number, row: number, fn: (r: EditRow) => EditRow): EditableProgram =>
  onDayId(p, day, (d) => ({ ...d, exercises: d.exercises.map((r) => (r.id === row ? fn(r) : r)) }))

export function applyProgramField(p: EditableProgram, c: ProgramField): EditableProgram {
  switch (c.t) {
    case 'info': return { ...p, ...c.patch }
    case 'day': return onDayId(p, c.day, (d) => ({ ...d, ...c.patch }))
    case 'row': return onRowId(p, c.day, c.row, (r) => ({ ...r, ...c.patch }))
    case 'set': return onRowId(p, c.day, c.row, (r) => ({ ...r, sets: r.sets.map((s) => (s.id === c.set ? withoutOffer({ ...s, ...c.patch }) : s)) }))
  }
}

/** Whether two waiting changes go out as one request: the sets of one exercise. */
export const sentTogether = (a: ProgramField, b: ProgramField): boolean => a.t === 'set' && b.t === 'set' && a.day === b.day && a.row === b.row

export async function sendProgramField(api: ProgramEditApi, confirmed: EditableProgram, c: ProgramField, more: ProgramField[] = []): Promise<EditableProgram> {
  const id = confirmed.id
  switch (c.t) {
    case 'info': return merge(confirmed, await api.updateInfo(id, c.patch))
    case 'day': return merge(confirmed, await api.updateDay(id, c.day, c.patch))
    case 'row': return merge(confirmed, await api.updateExercise(id, c.day, c.row, c.patch))
    case 'set': {
      // The server takes an exercise's sets as one list, so it is made of the list it holds now.
      const now = editableProgram(await api.get(id), confirmed)
      const sets = now.days.find((d) => d.id === c.day)?.exercises.find((r) => r.id === c.row)?.sets ?? []
      const changes = [c, ...more] as Extract<ProgramField, { t: 'set' }>[]
      const found = changes.filter((x) => sets.some((s) => s.id === x.set))
      // A set named by its id alone keeps what it has.
      const next = found.length ? merge(now, await api.updateExercise(id, c.day, c.row, { sets: sets.map((s) => Object.assign({ id: s.id! }, ...found.filter((x) => x.set === s.id).map((x) => x.patch))) })) : now
      const lost = changes.find((x) => !found.includes(x))
      if (lost) throw new EditError('row', { doc: next, lost })
      return next
    }
  }
}

// ---- what needs signal

/** Makes `op` on `now`, the program as just read, and answers the server's copy. Without the
 *  one-part requests (`parts` false) the whole program is saved. */
export async function sendProgramOp(api: ProgramEditApi, now: EditableProgram, op: ProgramOp, parts: boolean): Promise<EditableProgram> {
  const id = now.id
  const day = 'day' in op && typeof op.day === 'string' ? now.days.find((d) => d.key === op.day) : undefined
  const row = op.t === 'row' ? day?.exercises.find((r) => r.key === op.row) : undefined
  // Gone elsewhere since it was asked for.
  if ((op.t === 'row' && !row) || ((op.t === 'day' || op.t === 'addRows' || op.t === 'order' || op.t === 'restoreRow' || op.t === 'removeDay') && !day)
    || (op.t === 'removeRows' && !op.rows.every((key) => day?.exercises.some((r) => r.key === key)))) throw new EditError('row')
  const after = applyProgramOp(now, op)
  if (!parts && op.t !== 'resolve') return byPlace(await api.update(id, programRequest(after)), after)

  const answer = (c: ProgramChange) => merge(now, c)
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
    case 'addDay': return answer(await api.addDay(id, {
      client_id: op.day.key, name: op.day.name || undefined, is_rest_day: op.day.is_rest_day, position: op.at,
      ...(op.copyOf != null ? { copy_of: op.copyOf } : {}),
    }))
    case 'day': return answer(await api.updateDay(id, day!.id!, op.patch))
    case 'removeDay': return answer(await api.removeDay(id, day!.id!))
    case 'restoreDay': return answer(await api.restoreDay(id, op.day.id!))
    case 'addRows': return answer(await api.addExercises(id, day!.id!, { ...(op.at != null ? { position: op.at } : {}), exercises: op.rows.map(newRowRequest) }))
    case 'removeRows': {
      let next = now
      for (const key of op.rows) {
        const gone = day?.exercises.find((r) => r.key === key)
        if (gone?.id != null) next = merge(next, await api.removeExercise(id, day!.id!, gone.id))
      }
      return next
    }
    case 'restoreRow': {
      const restored = answer(await api.restoreExercise(id, day!.id!, op.row.id!))
      // The neighbours' superset labels were taken by the removal.
      const rows = restored.days.find((d) => d.id === day!.id)?.exercises ?? []
      if (rows.every((r) => !(r.key in op.groups) || (r.superset_group ?? null) === op.groups[r.key])) return restored
      return merge(restored, await api.orderExercises(id, day!.id!, rows.flatMap((r) => (r.id != null ? [{ id: r.id, superset_group: r.key in op.groups ? op.groups[r.key] : r.superset_group ?? null }] : []))))
    }
    case 'order': {
      const rows = after.days.find((d) => d.key === op.day)!.exercises
      return answer(await api.orderExercises(id, day!.id!, rows.flatMap((r) => (r.id != null ? [{ id: r.id, superset_group: r.superset_group ?? null }] : []))))
    }
    case 'row': {
      const { exercise: _exercise, sets, ...fields } = op.patch
      const data: UpdateProgramExerciseRequest = { ...fields }
      const next = after.days.find((d) => d.key === op.day)!.exercises.find((r) => r.key === op.row)!
      // A swap gives the row new sets, so none of the old ids are named.
      if (sets || op.sets) data.sets = next.sets.map((s) => setRequest(s, op.patch.exercise_id === undefined ? row!.sets.find((o) => o.key === s.key) : undefined))
      const made = answer(await api.updateExercise(id, day!.id!, row!.id!, data))
      if (!data.sets) return made
      // The answer to this exercise's whole list: the sets in the order sent, so their names by place.
      return onRows(made, op.day, (rows) => rows.map((r) => (r.key === op.row ? { ...r, sets: r.sets.map((s, i) => ({ ...s, key: next.sets[i]?.key ?? s.key })) } : r)))
    }
  }
}
