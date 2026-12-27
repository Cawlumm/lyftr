import type { Program, ProgramChange } from '../types'
import {
  applyProgramField, editableProgram, freshDay, sendProgramField, sendProgramOp, setsDelta, splitProgramOp, undoOfProgramOp,
  type EditableProgram, type ProgramEditApi, type ProgramOp,
} from './programEdit'

const ex = (id: number, name: string) => ({ id, name, muscle_group: 'chest', tracking_type: 'weight_reps' })
const set = (id: number, weight = 100) => ({ id, set_number: 1, target_reps: 8, target_weight: weight })
const row = (id: number, sets = [set(id * 10)], group: number | null = null) => ({
  id, exercise_id: id, exercise: ex(id, `E${id}`), notes: '', rest_seconds: 90, superset_group: group, sets,
})
const program = (): Program => ({
  id: 3, name: 'PPL', notes: '', created_at: '', current_day_index: 0, done_day_ids: [],
  days: [
    { id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [row(1, [{ ...set(10), suggested_reps: 8, suggested_weight: 105 } as never]), row(2)] },
    { id: 2, order_index: 1, is_rest_day: false, name: 'Pull', exercises: [row(3)] },
  ],
} as never)

// A server that keeps a program the way the one-part requests change it, and records what it is sent.
function fakeServer() {
  let p: Program = program()
  let next = 100
  const removed = new Map<number, unknown>()
  const calls: [string, ...unknown[]][] = []
  const answer = (...dayIds: number[]): ProgramChange => JSON.parse(JSON.stringify({
    program_id: p.id, name: p.name, notes: p.notes, current_day_index: 0, done_day_ids: [],
    day_ids: p.days.map((d) => d.id), days: p.days.filter((d) => dayIds.includes(d.id!)),
  }))
  const day = (id: number) => p.days.find((d) => d.id === id)!
  const api: ProgramEditApi = {
    get: async () => p,
    update: async (_id, data) => {
      calls.push(['update', data])
      const d = data as { name: string; notes: string; days: Program['days'] }
      p = { ...p, name: d.name, notes: d.notes, days: d.days.map((x, i) => ({ ...x, id: x.id ?? next++, exercises: x.exercises.map((r) => ({ ...r, id: next++, exercise: ex(r.exercise_id, `E${r.exercise_id}`), sets: r.sets.map((s) => ({ ...s, id: next++ })) })) })) } as never
      return JSON.parse(JSON.stringify(p))
    },
    updateInfo: async (_id, data) => { calls.push(['updateInfo', data]); p = { ...p, ...data }; return answer() },
    orderDays: async (_id, ids) => { calls.push(['orderDays', ids]); p = { ...p, days: ids.map(day) }; return answer() },
    addDay: async (_id, data) => { calls.push(['addDay', data]); const id = next++; p.days.push({ id, client_id: data.client_id, order_index: p.days.length, is_rest_day: !!data.is_rest_day, name: data.name ?? '', exercises: [] }); return answer(id) },
    updateDay: async (_id, dayId, data) => { calls.push(['updateDay', dayId, data]); Object.assign(day(dayId), data); return answer(dayId) },
    removeDay: async (_id, dayId) => { calls.push(['removeDay', dayId]); removed.set(dayId, day(dayId)); p = { ...p, days: p.days.filter((d) => d.id !== dayId) }; return answer() },
    restoreDay: async (_id, dayId) => { calls.push(['restoreDay', dayId]); p.days.unshift(removed.get(dayId) as never); return answer(dayId) },
    addExercises: async (_id, dayId, data) => { calls.push(['addExercises', dayId, data]); day(dayId).exercises.push(...data.exercises.map((r) => ({ ...r, id: next++, exercise: ex(r.exercise_id, 'new'), sets: (r.sets ?? []).map((s) => ({ ...s, id: next++ })) })) as never[]); return answer(dayId) },
    updateExercise: async (_id, dayId, rowId, data) => {
      calls.push(['updateExercise', dayId, rowId, data])
      const r = day(dayId).exercises.find((x) => x.id === rowId)!
      const { sets, ...fields } = data
      Object.assign(r, fields)
      if (sets) r.sets = sets.map((s) => ({ ...r.sets.find((o) => o.id === s.id), ...s, id: s.id ?? next++ })) as never
      return answer(dayId)
    },
    removeExercise: async (_id, dayId, rowId) => { calls.push(['removeExercise', dayId, rowId]); const d = day(dayId); removed.set(rowId, d.exercises.find((r) => r.id === rowId)); d.exercises = d.exercises.filter((r) => r.id !== rowId); return answer(dayId) },
    restoreExercise: async (_id, dayId, rowId) => { calls.push(['restoreExercise', dayId, rowId]); day(dayId).exercises.splice(rowId === 2 ? 1 : 0, 0, removed.get(rowId) as never); return answer(dayId) },
    orderExercises: async (_id, dayId, rows) => { calls.push(['orderExercises', dayId, rows]); const d = day(dayId); d.exercises = rows.map((x) => ({ ...d.exercises.find((r) => r.id === x.id)!, superset_group: x.superset_group })); return answer(dayId) },
    resolveSuggestions: async (_id, data) => { calls.push(['resolve', data]); return JSON.parse(JSON.stringify(p)) },
  }
  return { api, calls, now: () => p }
}

const names = (p: EditableProgram, d = 0) => p.days[d].exercises.map((r) => r.exercise_id)
const reps = (p: EditableProgram, at: number, value: number): ProgramOp => {
  const row = p.days[0].exercises[at]
  return { t: 'row', day: p.days[0].key, row: row.key, patch: {}, sets: setsDelta(row.sets, row.sets.map((s) => ({ ...s, target_reps: value })))! }
}

const at = (p: EditableProgram, i: number) => p.days[0].exercises[i]
const editReps = (p: EditableProgram, i: number, value: number): ProgramOp => {
  const row = at(p, i)
  return { t: 'row', day: p.days[0].key, row: row.key, patch: {}, sets: setsDelta(row.sets, row.sets.map((s) => ({ ...s, target_reps: value })))! }
}
const moreSet = (p: EditableProgram): ProgramOp => {
  const row = at(p, 0)
  return { t: 'row', day: p.days[0].key, row: row.key, patch: {}, sets: setsDelta(row.sets, [...row.sets, { key: 'more', set_number: 2, target_reps: 3, target_weight: 100 }])! }
}
const start = () => editableProgram(program())

describe('what may wait without signal', () => {
  it('is each field of each id of a sheet, and a name; what adds or removes a set is left over', () => {
    const p = start()
    const row = at(p, 0)
    const op: ProgramOp = { t: 'row', day: p.days[0].key, row: row.key, patch: { rest_seconds: 120 }, sets: { edit: { [row.sets[0].key]: { target_reps: 5 } }, add: [{ at: 1, set: { key: 'n', set_number: 2, target_reps: 3, target_weight: 1 } }], remove: [] } }
    expect(splitProgramOp(p, op)).toEqual({
      fields: [{ t: 'row', day: 1, row: 1, patch: { rest_seconds: 120 } }, { t: 'set', day: 1, row: 1, set: 10, patch: { target_reps: 5 } }],
      rest: { t: 'row', day: p.days[0].key, row: row.key, patch: {}, sets: { edit: {}, add: (op as { sets: { add: unknown[] } }).sets.add, remove: [] } },
    })
    expect(splitProgramOp(p, { t: 'info', patch: { name: 'A' } }).rest).toBeNull()
    expect(splitProgramOp(p, { t: 'day', day: p.days[0].key, patch: { name: 'A' } })).toEqual({ fields: [{ t: 'day', day: 1, patch: { name: 'A' } }], rest: null })
  })

  it.each([
    ['a free day', (p: EditableProgram): ProgramOp => ({ t: 'day', day: p.days[0].key, patch: { is_rest_day: true } })],
    ['a removed day', (p: EditableProgram): ProgramOp => ({ t: 'removeDay', day: p.days[0].key })],
    ['a new order', (p: EditableProgram): ProgramOp => ({ t: 'order', day: p.days[0].key, rows: [] })],
    ['a removed exercise', (p: EditableProgram): ProgramOp => ({ t: 'removeRows', day: p.days[0].key, rows: [at(p, 0).key] })],
    ['a swap', (p: EditableProgram): ProgramOp => ({ t: 'row', day: p.days[0].key, row: at(p, 0).key, patch: { exercise_id: 9 } })],
    ['accepted weights', (): ProgramOp => ({ t: 'resolve', accept: ['s10'], dismiss: [] })],
  ])('is not %s', (_name, op) => {
    const made = op(start())
    expect(splitProgramOp(start(), made)).toEqual({ fields: [], rest: made })
  })

  it('sends one set as it is now beside the others named by id alone, so their values stay', async () => {
    const { api, calls, now } = fakeServer()
    now().days[0].exercises[0].sets.push(set(11, 140) as never)
    const field = { t: 'set', day: 1, row: 1, set: 10, patch: { target_weight: 190 } } as const
    expect(applyProgramField(start(), field).days[0].exercises[0].sets[0].target_weight).toBe(190)
    await sendProgramField(api, start(), field)
    expect(calls[0][3]).toEqual({ sets: [{ id: 10, target_weight: 190 }, { id: 11 }] })
  })

  it('hands back what it saved when one of the sets it was for is gone', async () => {
    const { api, calls } = fakeServer()
    const lost = { t: 'set', day: 1, row: 1, set: 99, patch: { target_weight: 150 } } as const
    const failed = await sendProgramField(api, start(), { t: 'set', day: 1, row: 1, set: 10, patch: { target_weight: 150 } }, [lost]).catch((e) => e)
    expect(calls).toHaveLength(1)
    expect(failed).toMatchObject({ edit: 'row', partly: { doc: { id: start().id }, lost } })
  })

  it('says so when the set it is for is gone', async () => {
    const { api, calls } = fakeServer()
    await expect(sendProgramField(api, start(), { t: 'set', day: 1, row: 1, set: 99, patch: {} })).rejects.toMatchObject({ edit: 'row' })
    expect(calls).toEqual([])
  })
})

describe('what needs signal', () => {
  it('adds a set to the list as it was just read, keeping what another device changed', async () => {
    const { api, calls, now } = fakeServer()
    const op = moreSet(start())
    now().days[0].exercises[0].sets[0].target_weight = 140
    const made = await sendProgramOp(api, editableProgram(now()), op, true)
    expect(calls[0][3]).toEqual({ sets: [{ id: 10 }, { target_reps: 3, target_weight: 100, target_duration: 0, target_distance: 0 }] })
    expect(made.days[0].exercises[0].sets.map((s) => s.target_weight)).toEqual([140, 100])
  })

  it.each([true, false])('gives back a removed exercise in its place (one-part requests: %s)', async (parts) => {
    const { api } = fakeServer()
    const remove: ProgramOp = { t: 'removeRows', day: 'd1', rows: ['r2'] }
    const back = undoOfProgramOp(start(), remove)!
    const gone = await sendProgramOp(api, start(), remove, parts)
    expect(names(gone)).toEqual([1])
    expect(names(await sendProgramOp(api, gone, back, parts))).toEqual([1, 2])
  })

  it('copies a day in the server’s one request', async () => {
    const { api, calls } = fakeServer()
    await sendProgramOp(api, start(), { t: 'addDay', day: freshDay(start().days[0], 2), at: 2, copyOf: 1 }, true)
    expect(calls).toHaveLength(1)
    expect(calls[0][1]).toMatchObject({ copy_of: 1, position: 2 })
  })

  it('saves the whole program on an old server, with every day named', async () => {
    const { api, calls } = fakeServer()
    await sendProgramOp(api, start(), { t: 'info', patch: { name: 'New' } }, false)
    expect(calls[0][1]).toMatchObject({ name: 'New', day_ids_known: true, days: [{ id: 1 }, { id: 2 }] })
  })

  it('takes a waiting weight by the id of its set', async () => {
    const { api, calls } = fakeServer()
    await sendProgramOp(api, start(), { t: 'resolve', accept: ['s10'], dismiss: [] }, true)
    expect(calls[0]).toEqual(['resolve', { accept: [10], dismiss: [] }])
  })

  it('says so for a row another device removed', async () => {
    const { api, calls, now } = fakeServer()
    const op = editReps(start(), 1, 3)
    now().days[0].exercises.pop()
    await expect(sendProgramOp(api, editableProgram(now()), op, true)).rejects.toMatchObject({ edit: 'row' })
    expect(calls).toEqual([])
  })
})
