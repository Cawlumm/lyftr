import type { Program, ProgramChange } from '../types'
import {
  applyProgramOp, editableProgram, sameProgramRow, sendProgramOp, setsDelta, undoOfProgramOp,
  type EditableProgram, type ProgramEditApi, type ProgramOp,
} from './programEdit'
import { createEditQueues, type EditQueue } from '../stores/editQueues'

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

const phone = () => {
  let kept: string | null = null
  return { get: async () => kept, set: async (_k: string, v: string) => { kept = v }, remove: async () => { kept = null } }
}
const me = { user_id: 1, server_url: '' }

function queueOf(api: ProgramEditApi, parts: boolean): EditQueue<EditableProgram, ProgramOp> {
  const queues = createEditQueues({
    storage: phone(),
    owner: () => me,
    kinds: { program: { apply: applyProgramOp, same: sameProgramRow, whole: () => !parts, send: (doc: EditableProgram, op: ProgramOp) => sendProgramOp(api, doc, op, parts) } },
  })
  return queues.open<EditableProgram, ProgramOp>('program', 3, editableProgram(program()), parts)!
}

const names = (p: EditableProgram, d = 0) => p.days[d].exercises.map((r) => r.exercise_id)
const reps = (p: EditableProgram, at: number, value: number): ProgramOp => {
  const row = p.days[0].exercises[at]
  return { t: 'row', day: p.days[0].key, row: row.key, patch: {}, sets: setsDelta(row.sets, row.sets.map((s) => ({ ...s, target_reps: value })))! }
}

describe('a program changed one part at a time', () => {
  it('sends two quick changes in the order made, and the last word wins', async () => {
    const { api, calls, now } = fakeServer()
    const q = queueOf(api, true)
    q.push(reps(q.state().view, 0, 9))
    q.push(reps(q.state().view, 0, 10))
    expect(q.state().view.days[0].exercises[0].sets[0].target_reps).toBe(10)
    await q.settled()
    expect(calls.map((c) => (c[3] as { sets: { target_reps: number }[] }).sets[0].target_reps)).toEqual([9, 10])
    expect(now().days[0].exercises[0].sets[0].target_reps).toBe(10)
  })

  it('names only what changed, so another set keeps its waiting weight', async () => {
    const { api, calls } = fakeServer()
    const q = queueOf(api, true)
    const view = q.state().view
    const r = view.days[0].exercises[0]
    const more = { key: 'more', set_number: 2, target_reps: 8, target_weight: 100 }
    q.push({ t: 'row', day: view.days[0].key, row: r.key, patch: { rest_seconds: 120 }, sets: { edit: {}, add: [{ at: 1, set: more }], remove: [] } })
    // Before any answer: the page keeps the waiting weight too.
    expect(q.state().view.days[0].exercises[0].sets[0].suggested_weight).toBe(105)
    await q.settled()
    expect(calls[0][3]).toEqual({ rest_seconds: 120, sets: [{ id: 10 }, { target_reps: 8, target_weight: 100, target_duration: 0, target_distance: 0 }] })
    expect(q.state().view.days[0].exercises[0].sets[0].suggested_weight).toBe(105)
  })

  it('puts a refused change back and says why', async () => {
    const { api } = fakeServer()
    const refused = { response: { status: 422, data: { error: 'no', code: 'INVALID' } } }
    api.updateExercise = async () => { throw refused }
    const q = queueOf(api, true)
    q.push(reps(q.state().view, 1, 3))
    await q.settled()
    expect(q.state().view.days[0].exercises[1].sets[0].target_reps).toBe(8)
    expect(q.state().failure).toEqual(refused)
  })

  it('keeps changes without signal and sends them in order when it is back', async () => {
    const { api, calls, now } = fakeServer()
    const real = api.updateInfo
    api.updateInfo = async () => { throw new Error('offline') }
    const q = queueOf(api, true)
    q.push({ t: 'info', patch: { name: 'A' } })
    q.push({ t: 'info', patch: { name: 'B' } })
    await q.settled()
    expect(q.state()).toMatchObject({ waiting: true, pending: 2 })
    expect(q.state().view.name).toBe('B')
    api.updateInfo = real
    q.retry()
    await q.settled()
    expect(calls.map((c) => c[1])).toEqual([{ name: 'A' }, { name: 'B' }])
    expect(now().name).toBe('B')
  })

  it.each([true, false])('gives back a removed exercise in its place with its superset (one-part requests: %s)', async (parts) => {
    const { api, calls } = fakeServer()
    const q = queueOf(api, parts)
    const day = q.state().view.days[0].key
    q.push({ t: 'order', day, rows: q.state().view.days[0].exercises.map((r) => ({ key: r.key, group: 1 })) })
    await q.settled()
    const remove: ProgramOp = { t: 'removeRows', day, rows: [q.state().view.days[0].exercises[1].key] }
    const back = undoOfProgramOp(q.state().view, remove)!
    q.push(remove)
    await q.settled()
    expect(names(q.state().view)).toEqual([1])
    q.push(back)
    await q.settled()
    expect(q.state().failure).toBeNull()
    expect(names(q.state().view)).toEqual([1, 2])
    expect(q.state().view.days[0].exercises.map((r) => r.superset_group)).toEqual([1, 1])
    expect(calls.map((c) => c[0])).toContain(parts ? 'restoreExercise' : 'update')
  })

  it('gives back a removed day with its ids', async () => {
    const { api, calls } = fakeServer()
    const q = queueOf(api, true)
    const remove: ProgramOp = { t: 'removeDay', day: q.state().view.days[0].key }
    const back = undoOfProgramOp(q.state().view, remove)!
    q.push(remove)
    q.push(back)
    await q.settled()
    expect(calls.map((c) => c.slice(0, 2))).toEqual([['removeDay', 1], ['restoreDay', 1]])
    expect(q.state().view.days.map((d) => d.id)).toEqual([1, 2])
  })

  it('gives a day its exercises again after being made a free day, on an old server', async () => {
    const { api, now } = fakeServer()
    const q = queueOf(api, false)
    const op: ProgramOp = { t: 'day', day: q.state().view.days[0].key, patch: { is_rest_day: true } }
    const back = undoOfProgramOp(q.state().view, op)!
    q.push(op)
    await q.settled()
    expect(now().days[0].exercises).toEqual([])
    q.push(back)
    await q.settled()
    expect(now().days[0].exercises.map((r) => r.exercise_id)).toEqual([1, 2])
  })

  it('changes a row added a moment ago, before it had an id', async () => {
    const { api, calls } = fakeServer()
    const q = queueOf(api, true)
    const day = q.state().view.days[0].key
    q.push({ t: 'addRows', day, rows: [{ key: 'new', client_id: 'new', exercise_id: 9, exercise: ex(9, 'E9') as never, sets: [{ key: 'n1', set_number: 1, target_reps: 10, target_weight: 0 }] }] })
    q.push({ t: 'row', day, row: 'new', patch: { notes: 'slow' } })
    await q.settled()
    // The key goes along, so a repeated request adds nothing twice.
    expect(calls[0][2]).toMatchObject({ exercises: [{ client_id: 'new' }] })
    const last = calls[calls.length - 1]
    expect(last.slice(0, 2)).toEqual(['updateExercise', 1])
    expect(q.state().view.days[0].exercises.map((r) => r.key)).toContain('new')
    expect(q.state().view.days[0].exercises[2].notes).toBe('slow')
  })

  it('saves the whole program on an old server, weights in pounds, with every day named', async () => {
    const { api, calls } = fakeServer()
    const q = queueOf(api, false)
    q.push({ t: 'info', patch: { name: 'New' } })
    await q.settled()
    expect(calls[0][1]).toMatchObject({ name: 'New', day_ids_known: true, days: [{ id: 1 }, { id: 2 }] })
  })

  it('takes a waiting weight by the id of its set', async () => {
    const { api, calls } = fakeServer()
    const q = queueOf(api, true)
    const s = q.state().view.days[0].exercises[0].sets[0]
    q.push({ t: 'resolve', accept: [s.key], dismiss: [] })
    expect(q.state().view.days[0].exercises[0].sets[0].target_weight).toBe(105)
    await q.settled()
    expect(calls[0]).toEqual(['resolve', { accept: [10], dismiss: [] }])
  })

  it.each([
    ['exercise', (q: ReturnType<typeof queueOf>): [ProgramOp, ProgramOp] => {
      const day = q.state().view.days[0].key
      const add: ProgramOp = { t: 'addRows', day, rows: [{ key: 'new', client_id: 'new', exercise_id: 9, exercise: ex(9, 'E9') as never, sets: [{ key: 'n1', set_number: 1, target_reps: 10, target_weight: 0 }] }] }
      return [add, { t: 'removeRows', day, rows: ['new'] }]
    }],
    ['day', (): [ProgramOp, ProgramOp] => {
      const day = { key: 'd', client_id: 'd', order_index: 2, is_rest_day: false, name: 'Legs', exercises: [] }
      return [{ t: 'addDay', day, at: 2 }, { t: 'removeDay', day: 'd' }]
    }],
  ])('gives back a new %s removed before it was sent', async (what, ops) => {
    const { api, now } = fakeServer()
    const real = api.addDay
    const realAdd = api.addExercises
    api.addDay = async () => { throw new Error('offline') }
    api.addExercises = async () => { throw new Error('offline') }
    const q = queueOf(api, true)
    const [add, remove] = ops(q)
    q.push(add)
    const back = undoOfProgramOp(q.state().view, remove)!
    q.push(remove)
    q.push(back)
    await q.settled()
    api.addDay = real
    api.addExercises = realAdd
    q.retry()
    await q.settled()
    expect(q.state().pending).toBe(0)
    if (what === 'day') expect(now().days.map((d) => d.name)).toEqual(['Push', 'Pull', 'Legs'])
    else expect(now().days[0].exercises.map((r) => r.exercise_id)).toEqual([1, 2, 9])
  })
})
