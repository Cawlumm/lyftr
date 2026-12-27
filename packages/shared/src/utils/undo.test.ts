import type { Program, Workout } from '../types'
import { editableProgram, freshDay, sendProgramField, sendProgramOp, setsDelta, splitProgramOp, undoOfProgramOp, type EditableProgram, type ProgramEditApi, type ProgramOp } from './programEdit'
import { editableWorkout, sendWorkoutChange, sendWorkoutField, splitWorkoutChange, undoOfWorkoutChange, type EditableWorkout, type WorkoutChange, type WorkoutWrites } from './workoutEdit'
import { uuidV4 } from './uuid'

// Undo after every kind of change, on a server with the one-part requests and on an older one, whose
// every save of the whole gives rows new ids. Each step reads the document as the page does.

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const exercise = (id: number) => ({ id, name: `E${id}`, tracking_type: 'weight_reps' })

// ---- programs

const target = (id: number, weight: number) => ({ id, set_number: 1, target_reps: 5, target_weight: weight, target_duration: 0, target_distance: 0 })
const prow = (id: number, ex: number, group: number | null = null) => ({ id, exercise_id: ex, exercise: exercise(ex), notes: `n${ex}`, rest_seconds: 60, superset_group: group, sets: [target(id * 10, 100 + ex), target(id * 10 + 1, 200 + ex)] })
const program = (): Program => ({
  id: 3, name: 'PPL', notes: 'mine', created_at: '', current_day_index: 0, done_day_ids: [],
  days: [
    { id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [prow(1, 7), prow(2, 8)] },
    { id: 2, order_index: 1, is_rest_day: false, name: 'Pull', exercises: [prow(3, 9)] },
  ],
}) as never

// Modelled on the backend: removed rows come back with their ids, a whole save makes new ones.
function programServer(parts: boolean) {
  let held: any = program()
  let next = 1000
  const removed = new Map<number, { item: any; at: number }>()
  const day = (id: number) => held.days.find((d: any) => d.id === id)
  const answer = (...ids: number[]) => copy({ program_id: 3, name: held.name, notes: held.notes, current_day_index: 0, done_day_ids: [], day_ids: held.days.map((d: any) => d.id), days: held.days.filter((d: any) => ids.includes(d.id)) })
  const added = (r: any) => ({ ...r, id: next++, exercise: exercise(r.exercise_id), superset_group: null, sets: r.sets.map((s: any) => ({ ...s, id: next++ })) })
  const take = (list: any[], id: number) => { const at = list.findIndex((x) => x.id === id); removed.set(id, { item: list[at], at }); list.splice(at, 1) }
  const back = (list: any[], id: number) => { const was = removed.get(id)!; list.splice(was.at, 0, was.item) }
  const api = {
    get: async () => copy(held),
    update: async (_id: number, data: any) => {
      held = {
        ...held, name: data.name, notes: data.notes,
        days: data.days.map((d: any) => ({ ...d, id: held.days.some((o: any) => o.id === d.id) ? d.id : next++, exercises: d.exercises.map((r: any) => ({ ...added(r), superset_group: r.superset_group })) })),
      }
      return copy(held)
    },
    updateInfo: async (_i: number, data: object) => { Object.assign(held, data); return answer() },
    orderDays: async (_i: number, ids: number[]) => { held.days = ids.map(day); return answer() },
    addDay: async (_i: number, d: any) => {
      const from = d.copy_of ? day(d.copy_of) : null
      const made = { id: next++, client_id: d.client_id, name: d.name ?? '', is_rest_day: !!d.is_rest_day, order_index: d.position, exercises: (from?.exercises ?? []).map(added) }
      held.days.splice(d.position ?? held.days.length, 0, made)
      return answer(made.id)
    },
    updateDay: async (_i: number, id: number, data: object) => { Object.assign(day(id), data); return answer(id) },
    removeDay: async (_i: number, id: number) => { take(held.days, id); return answer() },
    restoreDay: async (_i: number, id: number) => { back(held.days, id); return answer(id) },
    addExercises: async (_i: number, id: number, d: any) => { day(id).exercises.splice(d.position ?? day(id).exercises.length, 0, ...d.exercises.map(added)); return answer(id) },
    updateExercise: async (_i: number, id: number, row: number, data: any) => {
      const r = day(id).exercises.find((x: any) => x.id === row)
      const { sets, ...fields } = data
      Object.assign(r, fields, fields.exercise_id ? { exercise: exercise(fields.exercise_id) } : {})
      if (sets) r.sets = sets.map((s: any) => ({ ...r.sets.find((o: any) => o.id === s.id), ...s, id: s.id ?? next++ }))
      return answer(id)
    },
    removeExercise: async (_i: number, id: number, row: number) => { take(day(id).exercises, row); return answer(id) },
    restoreExercise: async (_i: number, id: number, row: number) => { back(day(id).exercises, row); return answer(id) },
    orderExercises: async (_i: number, id: number, rows: any[]) => { day(id).exercises = rows.map((x) => ({ ...day(id).exercises.find((r: any) => r.id === x.id), superset_group: x.superset_group })); return answer(id) },
  } as never as ProgramEditApi
  return { api, parts, held: () => held }
}

// What a person would see, ids and names aside.
const seen = (p: any) => ({
  name: p.name, notes: p.notes,
  days: p.days.map((d: any) => [d.name, !!d.is_rest_day, (d.exercises ?? []).map((r: any) => [r.exercise_id, r.notes, r.rest_seconds, r.superset_group ?? null, r.sets.map((s: any) => [s.target_reps, s.target_weight])])]),
})

const row = (p: EditableProgram, i = 0) => p.days[0].exercises[i]
const sets = (p: EditableProgram, next: (list: EditableProgram['days'][0]['exercises'][0]['sets']) => typeof list): ProgramOp =>
  ({ t: 'row', day: p.days[0].key, row: row(p).key, patch: {}, sets: setsDelta(row(p).sets, next(row(p).sets))! })

const programChanges: [string, (p: EditableProgram) => ProgramOp][] = [
  ['a name and a description', () => ({ t: 'info', patch: { name: 'New', notes: 'other' } })],
  ['a day’s name', (p) => ({ t: 'day', day: p.days[0].key, patch: { name: 'Chest' } })],
  ['a free day', (p) => ({ t: 'day', day: p.days[0].key, patch: { is_rest_day: true } })],
  ['the days’ order', (p) => ({ t: 'dayOrder', days: [p.days[1].key, p.days[0].key] })],
  ['a new day', (p) => ({ t: 'addDay', day: freshDay({}, 2), at: p.days.length })],
  ['a copied day', (p) => ({ t: 'addDay', day: freshDay(p.days[0], 2), at: 2, copyOf: p.days[0].id })],
  ['a removed day', (p) => ({ t: 'removeDay', day: p.days[0].key })],
  ['an added exercise', (p) => { const key = uuidV4(); return { t: 'addRows', day: p.days[0].key, rows: [{ key, client_id: key, exercise_id: 9, exercise: exercise(9) as never, notes: '', rest_seconds: 60, sets: [{ key: uuidV4(), set_number: 1, target_reps: 3, target_weight: 50 }] }] } }],
  ['a removed exercise', (p) => ({ t: 'removeRows', day: p.days[0].key, rows: [row(p, 1).key] })],
  ['a new order', (p) => ({ t: 'order', day: p.days[0].key, rows: [row(p, 1), row(p, 0)].map((r) => ({ key: r.key, group: null })) })],
  ['a superset', (p) => ({ t: 'order', day: p.days[0].key, rows: p.days[0].exercises.map((r) => ({ key: r.key, group: 1 })) })],
  ['a note and a rest', (p) => ({ t: 'row', day: p.days[0].key, row: row(p).key, patch: { notes: 'slow', rest_seconds: 90 } })],
  ['a set’s weight', (p) => sets(p, (l) => l.map((s, i) => (i === 1 ? { ...s, target_weight: 250 } : s)))],
  ['an added set', (p) => sets(p, (l) => [...l, { key: uuidV4(), set_number: 3, target_reps: 2, target_weight: 300 }])],
  ['a removed set', (p) => sets(p, (l) => l.slice(0, 1))],
  ['a swap', (p) => ({ t: 'row', day: p.days[0].key, row: row(p).key, patch: { exercise_id: 9, exercise: exercise(9) as never } })],
]

// As the page makes a change: what may wait goes by itself, the rest is made on what was just read.
async function make(server: ReturnType<typeof programServer>, held: EditableProgram, op: ProgramOp): Promise<EditableProgram> {
  const { fields, rest } = server.parts ? splitProgramOp(held, op) : { fields: [], rest: op }
  let doc = held
  for (const f of fields) doc = await sendProgramField(server.api, doc, f)
  if (rest) doc = await sendProgramOp(server.api, editableProgram(await server.api.get(3), doc), rest, server.parts)
  return doc
}

describe.each([['one-part requests', true], ['an older server', false]])('Undo of a change to a program (%s)', (_server, parts) => {
  it.each(programChanges)('takes back %s', async (_name, change) => {
    const server = programServer(parts)
    const held = editableProgram(await server.api.get(3))
    const op = change(held)
    const back = undoOfProgramOp(held, op)!
    const after = await make(server, held, op)
    expect(seen(server.held())).not.toEqual(seen(program()))
    await make(server, editableProgram(await server.api.get(3), after), back)
    expect(seen(server.held())).toEqual(seen(program()))
  })
})

// ---- finished workouts

const done = (id: number, weight: number) => ({ id, set_number: 1, reps: 5, weight, duration: 0, distance: 0, rpe: 0, is_warmup: false })
const workout = (): Workout => ({
  id: 5, name: 'Push', notes: 'fine', duration: 60, started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0, created_at: '',
  exercises: [
    { id: 1, exercise_id: 7, exercise: exercise(7), notes: 'a', rest_seconds: 60, superset_group: 1, sets: [done(10, 100), done(11, 110)] },
    { id: 2, exercise_id: 8, exercise: exercise(8), notes: '', rest_seconds: 90, superset_group: 1, sets: [done(20, 200)] },
    { id: 3, exercise_id: 9, exercise: exercise(9), notes: '', rest_seconds: 90, superset_group: null, sets: [done(30, 300)] },
  ],
}) as never

function workoutServer(parts: boolean) {
  let held: any = workout()
  let next = 1000
  const block = (id: number) => held.exercises.find((e: any) => e.sets.some((s: any) => s.id === id))
  const sets = (e: any) => ({ workout_id: 5, workout_exercise_id: e?.id ?? 0, sets: copy(e?.sets ?? []) })
  const api = {
    get: async () => copy(held),
    update: async (_i: number, data: any) => {
      held = { ...held, ...data, exercises: data.exercises.map((e: any) => ({ ...e, id: next++, exercise: exercise(e.exercise_id), sets: e.sets.map((s: any) => ({ ...s, id: next++ })) })) }
      return copy(held)
    },
    updateInfo: async (_i: number, data: object) => { Object.assign(held, data); return copy(held) },
    addSet: async (_i: number, id: number, data: any) => {
      const e = held.exercises.find((x: any) => x.id === id)
      const { set_number, ...values } = data
      e.sets.splice(set_number - 1, 0, { id: next++, ...values })
      return sets(e)
    },
    updateSet: async (_i: number, id: number, data: object) => { const e = block(id); Object.assign(e.sets.find((s: any) => s.id === id), data); return sets(e) },
    removeSet: async (_i: number, id: number) => { const e = block(id); e.sets = e.sets.filter((s: any) => s.id !== id); return sets(e) },
  } as never as WorkoutWrites & { get: (id: number) => Promise<Workout> }
  return { api, parts, held: () => held }
}

const done2 = (w: any) => ({
  name: w.name, notes: w.notes, duration: w.duration,
  exercises: w.exercises.map((e: any) => [e.exercise_id, e.notes, e.rest_seconds, e.superset_group ?? null, e.sets.map((s: any) => [s.reps, s.weight])]),
})

const workoutChanges: [string, (w: EditableWorkout) => WorkoutChange][] = [
  ['a name and a note', () => ({ t: 'info', patch: { name: 'Pull', notes: 'other' } })],
  ['a set’s weight', (w) => ({ t: 'set', ex: w.exercises[0].key, set: w.exercises[0].sets[1].key, patch: { weight: 250 } })],
  ['an added set', (w) => ({ t: 'addSet', ex: w.exercises[0].key, key: uuidV4(), values: { reps: 2, weight: 50 }, at: 2 })],
  ['a removed set', (w) => ({ t: 'removeSet', ex: w.exercises[0].key, set: w.exercises[0].sets[0].key })],
  ['an added exercise', () => ({ t: 'addExercise', at: 3, row: { key: uuidV4(), exercise_id: 9, exercise: exercise(9) as never, sets: [] } })],
  ['a removed exercise', (w) => ({ t: 'removeExercise', ex: w.exercises[1].key })],
  ['a new order', (w) => ({ t: 'rows', rows: [w.exercises[2], w.exercises[0], w.exercises[1]].map((e) => ({ key: e.key, group: e.superset_group ?? null })) })],
  ['a split superset', (w) => ({ t: 'rows', rows: w.exercises.map((e) => ({ key: e.key, group: null })) })],
  ['a note and a rest', (w) => ({ t: 'exercise', ex: w.exercises[0].key, patch: { notes: 'slow', rest_seconds: 30 } })],
]

async function log(server: ReturnType<typeof workoutServer>, held: EditableWorkout, c: WorkoutChange): Promise<EditableWorkout> {
  const { fields, rest } = server.parts ? splitWorkoutChange(held, c) : { fields: [], rest: c }
  let doc = held
  for (const f of fields) doc = await sendWorkoutField(server.api, doc, f)
  if (rest) doc = await sendWorkoutChange(server.api, editableWorkout(await server.api.get(5), doc), rest, server.parts)
  return doc
}

describe.each([['one-part requests', true], ['an older server', false]])('Undo of a change to a finished workout (%s)', (_server, parts) => {
  it.each(workoutChanges)('takes back %s', async (_name, change) => {
    const server = workoutServer(parts)
    const held = editableWorkout(await server.api.get(5))
    const c = change(held)
    const back = undoOfWorkoutChange(held, c)!
    const after = await log(server, held, c)
    expect(done2(server.held())).not.toEqual(done2(workout()))
    await log(server, editableWorkout(await server.api.get(5), after), back)
    expect(done2(server.held())).toEqual(done2(workout()))
  })

  it('says so when what was to be removed is not there', async () => {
    const server = workoutServer(parts)
    const held = editableWorkout(await server.api.get(5))
    await expect(sendWorkoutChange(server.api, held, { t: 'removeExercise', ex: 'gone' }, parts)).rejects.toMatchObject({ edit: 'row' })
    const program = programServer(parts)
    const now = editableProgram(await program.api.get(3))
    await expect(sendProgramOp(program.api, now, { t: 'removeRows', day: now.days[0].key, rows: ['gone'] }, parts)).rejects.toMatchObject({ edit: 'row' })
    await expect(sendProgramOp(program.api, now, { t: 'removeDay', day: 'gone' }, parts)).rejects.toMatchObject({ edit: 'row' })
  })
})

it('writes an exercise’s waiting sets with one read and one write', async () => {
  const server = programServer(true)
  const held = editableProgram(await server.api.get(3))
  const get = jest.spyOn(server.api, 'get')
  const write = jest.spyOn(server.api, 'updateExercise')
  const field = (set: number) => ({ t: 'set' as const, day: 1, row: 1, set, patch: { target_weight: 300 + set } })
  await sendProgramField(server.api, held, field(10), [field(11)])
  expect(get).toHaveBeenCalledTimes(1)
  expect(write).toHaveBeenCalledTimes(1)
  expect(server.held().days[0].exercises[0].sets.map((s: any) => s.target_weight)).toEqual([310, 311])
})
