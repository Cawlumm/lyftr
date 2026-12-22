import type { StorageAdapter } from '../storage'
import type { Program, Workout } from '../types'
import { applyProgramOp, editableProgram, sameProgramRow, sendProgramOp, undoOfProgramOp, type EditableProgram, type ProgramEditApi, type ProgramOp } from '../utils/programEdit'
import { applyWorkoutChange, editableWorkout, sameWorkoutRow, savesWhole, sendWorkoutChange, type EditableWorkout, type WorkoutChange, type WorkoutWrites } from '../utils/workoutEdit'
import { createEditQueues } from './editQueues'

type Doc = { name: string; names: Record<string, string> }
type Change = { t: string; row: string; name: string; whole?: boolean }

const phone = () => {
  const kept = new Map<string, string>()
  const full = { now: false }
  const storage: StorageAdapter = {
    get: async (k) => kept.get(k) ?? null,
    set: async (k, v) => {
      if (full.now) throw new Error('QuotaExceededError')
      kept.set(k, v)
    },
    remove: async (k) => { kept.delete(k) },
  }
  return { kept, storage, full }
}
const offline = () => { throw new Error('Network Error') }
const doc: Doc = { name: 'PPL', names: { a: 'A', b: 'B' } }
const tick = () => new Promise((r) => setTimeout(r, 5))
const set = (row: string, name: string, whole?: boolean): Change => ({ t: 'name', row, name, ...(whole ? { whole } : {}) })
const me = { user_id: 1, server_url: 'https://one' }
const apply = (d: Doc, c: Change) => ({ ...d, names: { ...d.names, [c.row]: c.name } })
const saved = async (d: Doc, c: Change) => apply(d, c)
const answers = (status: number, data?: unknown) => ({ response: { status, data } })

// One run of the app: what is kept on the phone outlives it.
function run(storage: StorageAdapter, send: (d: Doc, c: Change) => Promise<Doc>, who: typeof me | null = me) {
  const signed = { now: who }
  const queues = createEditQueues({
    storage,
    // As in a browser, where two of these share the storage.
    tabs: true,
    owner: () => signed.now,
    kinds: { program: { apply, send, same: (a: Change, b: Change) => a.row === b.row, whole: (c: Change) => !!c.whole } },
  })
  return { queues, signed, open: () => queues.open<Doc, Change>('program', 3, doc, true)! }
}

async function leftWaiting(storage: StorageAdapter) {
  const app = run(storage, async () => offline())
  await app.queues.hydrated
  const q = app.open()
  q.push(set('a', 'one'))
  q.push(set('b', 'two'))
  await q.settled()
  await tick()
  return app
}

it('keeps what was not sent when the app is killed, and sends it once, in order', async () => {
  const { storage, kept } = phone()
  await leftWaiting(storage)
  const sent: string[] = []
  const next = run(storage, (d, c) => { sent.push(c.name); return saved(d, c) })
  await next.queues.hydrated
  expect(next.queues.pending()).toBe(2)
  expect(next.queues.get<Doc, Change>('program', 3)!.state().view.names).toEqual({ a: 'one', b: 'two' })
  expect(await next.queues.flush()).toBe(true)
  await tick()
  expect(sent).toEqual(['one', 'two'])
  expect(kept.size).toBe(0)
})

it.each([
  ['another account', { user_id: 2, server_url: 'https://one' }],
  ['another server', { user_id: 1, server_url: 'https://two' }],
  ['nobody', null],
])('neither sends nor counts them for %s, and still has them for their own', async (_name, other) => {
  const { storage } = phone()
  await leftWaiting(storage)
  const sent: Change[] = []
  const next = run(storage, (d, c) => { sent.push(c); return saved(d, c) }, other)
  await next.queues.flush()
  expect(sent).toEqual([])
  expect(next.queues.pending()).toBe(0)
  next.signed.now = me
  expect(next.queues.pending()).toBe(2)
  await next.queues.flush()
  expect(sent).toHaveLength(2)
})

it('does not send the next change once the one before it was answered under another session', async () => {
  const { storage } = phone()
  const calls: string[] = []
  const app = run(storage, async (d, c) => { calls.push(c.name); app.signed.now = { user_id: 2, server_url: 'https://one' }; return saved(d, c) })
  await app.queues.hydrated
  const q = app.open()
  q.push(set('a', 'one'))
  q.push(set('b', 'two'))
  await q.settled()
  expect(calls).toEqual(['one'])
  expect(q.state().pending).toBe(1)
})

it.each([
  ['an expired session, before the sign-out has got anywhere', answers(401, { error: 'token expired', code: 'INVALID_TOKEN' })],
  ["a restarting proxy's 404", answers(404, '404 page not found')],
  ['a 403 that is not ours', answers(403, { error: 'Forbidden' })],
  ['an ended plan', answers(402, { error: 'your plan has ended', code: 'PLAN_ENDED' })],
  ['a server that answers 500 for ever', answers(500, { error: 'boom', code: 'INTERNAL' })],
  ['no answer at all', new Error('Network Error')],
])('keeps every change through %s', async (_name, err) => {
  const { storage } = phone()
  const app = run(storage, async () => { throw err })
  await app.queues.hydrated
  const q = app.open()
  q.push(set('a', 'one'))
  q.push(set('b', 'two'))
  await q.settled()
  for (let i = 0; i < 3; i++) await app.queues.flush()
  expect(q.state()).toMatchObject({ pending: 2, waiting: true, failure: null })
})

it('gives up what waits when asked, and the server’s copy stands', async () => {
  const { storage, kept } = phone()
  const app = run(storage, async () => { throw answers(500) })
  await app.queues.hydrated
  const q = app.open()
  q.push(set('a', 'one'))
  await q.settled()
  q.discard()
  await tick()
  expect(q.state()).toMatchObject({ pending: 0, waiting: false, view: doc })
  expect(kept.size).toBe(0)
})

it('drops only what our own server refuses, and says so until it is closed', async () => {
  const { storage } = phone()
  const no = answers(422, { error: 'name is required', code: 'REQUIRED' })
  const app = run(storage, async (d, c) => { if (c.row === 'a') throw no; return saved(d, c) })
  await app.queues.hydrated
  const q = app.open()
  q.push(set('a', 'one'))
  q.push(set('b', 'two'))
  await q.settled()
  expect(q.state().view.names).toEqual({ a: 'A', b: 'two' })
  expect(q.state().failure).toMatchObject({ response: no.response })
  expect(app.queues.refused()).toMatchObject([{ kind: 'program', id: 3, name: 'PPL' }])
  q.dismiss()
  expect(app.queues.refused()).toEqual([])
})

it('keeps a refusal met with no page open, such as an exercise deleted meanwhile', async () => {
  const { storage } = phone()
  await leftWaiting(storage)
  const gone = answers(404, { error: 'exercise not found', code: 'EXERCISE_NOT_FOUND' })
  const next = run(storage, async (d, c) => { if (c.row === 'a') throw gone; return saved(d, c) })
  await next.queues.flush()
  await tick()
  const third = run(storage, saved)
  await third.queues.hydrated
  expect(third.queues.refused()).toMatchObject([{ failure: { response: gone.response } }])
  expect(third.queues.get<Doc, Change>('program', 3)!.state().view.names).toEqual({ a: 'A', b: 'two' })
})

it('removes the queue of a program that is gone, and says so', async () => {
  const { storage } = phone()
  await leftWaiting(storage)
  const next = run(storage, async () => { throw answers(404, { error: 'program not found', code: 'PROGRAM_NOT_FOUND' }) })
  await next.queues.flush()
  expect(next.queues.pending()).toBe(0)
  expect(next.queues.refused()).toMatchObject([{ failure: { edit: 'deleted' } }])
})

it('clears an account’s changes with the account', async () => {
  const { storage, kept } = phone()
  const app = await leftWaiting(storage)
  await app.queues.removeForUser(1)
  expect(app.queues.pending()).toBe(0)
  expect(kept.size).toBe(0)
})

describe('two tabs on one phone', () => {
  it('neither erases what the other keeps', async () => {
    const { storage } = phone()
    const a = run(storage, async () => offline())
    const b = run(storage, async () => offline())
    await Promise.all([a.queues.hydrated, b.queues.hydrated])
    a.open().push(set('a', 'one'))
    await tick()
    b.queues.open<Doc, Change>('program', 4, doc, true)!.push(set('b', 'two'))
    await tick()
    const next = run(storage, saved)
    await next.queues.hydrated
    expect(next.queues.pending()).toBe(2)
  })

  it('does not send again, later, what the other has already sent', async () => {
    const { storage } = phone()
    await leftWaiting(storage)
    const server: string[] = []
    const send = (d: Doc, c: Change) => { server.push(c.name); return saved(d, c) }
    const a = run(storage, send)
    const b = run(storage, send)
    await Promise.all([a.queues.hydrated, b.queues.hydrated])
    await a.queues.flush()
    const q = a.queues.get<Doc, Change>('program', 3)!
    q.push(set('a', 'newer'))
    await q.settled()
    await tick()
    await b.queues.flush()
    expect(server).toEqual(['one', 'two', 'newer'])
  })
})

describe('what needs the whole document', () => {
  it('is not kept: without signal it is said, and the old value stands', async () => {
    const { storage, kept } = phone()
    const app = run(storage, async () => offline())
    await app.queues.hydrated
    const q = app.open()
    q.push(set('a', 'zzz', true))
    await q.settled()
    await tick()
    expect(q.state()).toMatchObject({ pending: 0, view: doc, failure: { edit: 'signal' } })
    expect(kept.get('lyftr_edit_queue') ?? '').not.toContain('zzz')
  })
})

describe('storage that fails', () => {
  it('says the change is not kept when the phone will not store it', async () => {
    const { storage, full } = phone()
    const app = run(storage, async () => offline())
    await app.queues.hydrated
    full.now = true
    const q = app.open()
    q.push(set('a', 'one'))
    await q.settled()
    await tick()
    expect(q.state()).toMatchObject({ unsaved: true, pending: 1 })
    full.now = false
    q.push(set('b', 'two'))
    await q.settled()
    await tick()
    expect(q.state().unsaved).toBe(false)
  })

  it.each([
    ['not JSON', '{{{'],
    ['another version', '{"version":99,"queues":[{}]}'],
    ['a list from before', '[null]'],
    ['bad entries', JSON.stringify({ version: 1, queues: [null, 5, { kind: 'program', id: 9, user_id: 1, server_url: 'https://one', changes: [null] }, { kind: 'gone', id: 1 }] })],
    ['a change of an unknown shape', JSON.stringify({ version: 1, queues: [{ kind: 'program', id: 3, user_id: 1, server_url: 'https://one', doc, changes: [{ id: 'x', change: 7 }, null] }] })],
  ])('starts over %s', async (_name, raw) => {
    const { storage, kept } = phone()
    kept.set('lyftr_edit_queue', raw)
    const app = run(storage, saved)
    await app.queues.hydrated
    expect(app.queues.pending()).toBe(0)
    expect(app.queues.refused()).toEqual([])
  })

  it('keeps the good entry beside a bad one', async () => {
    const { storage, kept } = phone()
    await leftWaiting(storage)
    const held = JSON.parse(kept.get('lyftr_edit_queue')!)
    held.queues.unshift(null)
    kept.set('lyftr_edit_queue', JSON.stringify(held))
    const app = run(storage, saved)
    await app.queues.hydrated
    expect(app.queues.pending()).toBe(2)
  })
})

// ---- with the real programs and workouts

const exercise = { id: 1, name: 'Bench', tracking_type: 'weight_reps' }
const stored = (id: number, weight: number) => ({ id, set_number: 1, reps: 5, weight })
const workout = (sets = [stored(1, 100), stored(2, 200), stored(3, 300)], name = 'Push') => ({
  id: 5, name, notes: '', duration: 60, started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0, created_at: '',
  exercises: [{ id: 11, exercise_id: 1, exercise, notes: '', rest_seconds: 60, superset_group: null, sets }],
}) as never as Workout

// A workout server: what another device does is written straight into `held`.
function workoutServer() {
  const server = { held: workout(), up: true, sent: [] as unknown[] }
  const need = () => { if (!server.up) offline() }
  const answer = () => ({ workout_id: 5, workout_exercise_id: 11, sets: JSON.parse(JSON.stringify(server.held.exercises[0].sets)) })
  const api: WorkoutWrites = {
    get: async () => { need(); return JSON.parse(JSON.stringify(server.held)) },
    update: async (_id, data) => { need(); server.sent.push(data); server.held = { ...server.held, ...data, exercises: data.exercises.map((e, i) => ({ ...e, id: 90 + i, exercise, sets: e.sets.map((s, j) => ({ ...s, id: 900 + j })) })) } as never; return server.held },
    updateInfo: async (_id, data) => { need(); Object.assign(server.held, data); return server.held },
    addSet: async () => { need(); return answer() },
    updateSet: async (_id, setId, data) => {
      need()
      const found = server.held.exercises[0].sets.find((s) => s.id === setId)
      if (!found) throw answers(404, { error: 'not found', code: 'ENTRY_NOT_FOUND' })
      server.sent.push([setId, data])
      Object.assign(found, data)
      return answer()
    },
    removeSet: async () => { need(); return answer() },
  }
  return { server, api }
}
const workouts = (storage: StorageAdapter, api: WorkoutWrites, parts: boolean | undefined = true) => {
  const queues = createEditQueues({
    storage,
    owner: () => me,
    kinds: { workout: { apply: applyWorkoutChange, same: sameWorkoutRow, whole: savesWhole, send: (d: EditableWorkout, c: WorkoutChange, p: boolean) => sendWorkoutChange(api, d, c, p) } },
  })
  return { queues, open: () => queues.open<EditableWorkout, WorkoutChange>('workout', 5, editableWorkout(workout()), parts)! }
}
const weight = (set: string, value: number): WorkoutChange => ({ t: 'set', ex: 'e11', set, patch: { weight: value } })

it('writes each waiting change to its own set when another device deleted one meanwhile', async () => {
  const { server, api } = workoutServer()
  const app = workouts(phone().storage, api)
  await app.queues.hydrated
  const q = app.open()
  server.up = false
  q.push(weight('s2', 211))
  q.push(weight('s2', 222))
  q.push(weight('s3', 333))
  await q.settled()
  server.held.exercises[0].sets.shift()
  server.up = true
  await app.queues.flush()
  expect(server.sent).toEqual([[2, { weight: 211 }], [2, { weight: 222 }], [3, { weight: 333 }]])
})

it('says so when the set a waiting change is for has gone', async () => {
  const { server, api } = workoutServer()
  const app = workouts(phone().storage, api)
  await app.queues.hydrated
  const q = app.open()
  server.up = false
  q.push(weight('s2', 211))
  q.push(weight('s1', 111))
  await q.settled()
  server.held.exercises[0].sets.shift()
  server.up = true
  await app.queues.flush()
  expect(q.state().failure).toBeTruthy()
})

it('never names two sets by one name when another device removed one and added one', () => {
  const held = editableWorkout(workout([stored(1, 100), stored(2, 200)]))
  const now = editableWorkout(workout([stored(2, 200), stored(3, 300)]), held)
  expect(now.exercises[0].sets.map((s) => s.key)).toEqual(['s2', 's3'])
})

it.each([
  ['a note', { t: 'exercise', ex: 'e11', patch: { notes: 'slow' } } as WorkoutChange, true],
  ['any change on an older server', weight('s2', 205), false],
])('writes no old value over newer ones with %s', async (_name, change, parts) => {
  const { server, api } = workoutServer()
  const app = workouts(phone().storage, api, parts)
  await app.queues.hydrated
  const q = app.open()
  // A tablet renamed it and changed a weight since this copy was read.
  server.held = workout([{ ...stored(1, 100), weight: 150 }, stored(2, 200), stored(3, 300)], 'Renamed')
  q.push(change)
  await q.settled()
  expect(server.held.name).toBe('Renamed')
  expect(server.held.exercises[0].sets[0].weight).toBe(150)
})

const program = () => ({ id: 3, name: 'PPL', notes: '', created_at: '', current_day_index: 0, days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [] }] }) as never as Program

it('sends nothing while the server has not said what it takes', async () => {
  const update = jest.fn()
  const info = jest.fn()
  const queues = createEditQueues({
    storage: phone().storage,
    owner: () => me,
    kinds: { program: { apply: applyProgramOp, same: sameProgramRow, whole: () => false, send: (d: EditableProgram, op: ProgramOp, parts: boolean) => sendProgramOp({ update, updateInfo: info } as never, d, op, parts) } },
  })
  await queues.hydrated
  const q = queues.open<EditableProgram, ProgramOp>('program', 3, editableProgram(program()), undefined)!
  q.push({ t: 'info', patch: { name: 'New' } })
  await q.settled()
  expect(update).not.toHaveBeenCalled()
  expect(info).not.toHaveBeenCalled()
  expect(q.state()).toMatchObject({ pending: 1, waiting: true })
})

it('makes a new day removed before it was sent once, with its exercises, after a lost answer', async () => {
  const days: { id: number; client_id?: string; exercises: unknown[]; name: string }[] = [{ id: 1, name: 'Push', exercises: [] }]
  let next = 10
  let lose = 1
  let up = false
  const change = () => ({ program_id: 3, name: 'PPL', notes: '', current_day_index: 0, done_day_ids: [], day_ids: days.map((d) => d.id), days: [] as unknown[] })
  const api = {
    get: async () => ({ ...program(), days: JSON.parse(JSON.stringify(days)) }),
    addDay: async (_id: number, data: { client_id: string; name: string }) => {
      if (!up) offline()
      // A client_id already used adds nothing.
      if (days.some((d) => d.client_id === data.client_id)) return change()
      days.push({ id: next++, client_id: data.client_id, name: data.name, exercises: [] })
      return { ...change(), days: [JSON.parse(JSON.stringify(days[days.length - 1]))] }
    },
    addExercises: async (_id: number, dayId: number, data: { exercises: { client_id: string; exercise_id: number; sets: unknown[] }[] }) => {
      const day = days.find((d) => d.id === dayId)!
      for (const r of data.exercises) if (!(day.exercises as { client_id: string }[]).some((x) => x.client_id === r.client_id)) day.exercises.push({ ...r, id: next++, exercise, sets: [] })
      if (lose-- > 0) offline()
      return { ...change(), days: [JSON.parse(JSON.stringify(day))] }
    },
    removeDay: async (_id: number, dayId: number) => { days.splice(days.findIndex((d) => d.id === dayId), 1); return change() },
  } as never as ProgramEditApi
  const queues = createEditQueues({
    storage: phone().storage,
    owner: () => me,
    kinds: { program: { apply: applyProgramOp, same: sameProgramRow, whole: () => false, send: (d: EditableProgram, op: ProgramOp) => sendProgramOp(api, d, op, true) } },
  })
  await queues.hydrated
  const q = queues.open<EditableProgram, ProgramOp>('program', 3, editableProgram(program()), true)!
  const row = { key: 'r', client_id: 'r', exercise_id: 1, exercise, sets: [], notes: '' }
  q.push({ t: 'addDay', day: { key: 'd', client_id: 'd', order_index: 1, is_rest_day: false, name: 'Legs', exercises: [row as never] }, at: 1 })
  const remove: ProgramOp = { t: 'removeDay', day: 'd' }
  const back = undoOfProgramOp(q.state().view, remove)!
  q.push(remove)
  q.push(back)
  await q.settled()
  up = true
  for (let i = 0; i < 4; i++) await queues.flush()
  expect(q.state()).toMatchObject({ pending: 0, failure: null })
  expect(days.map((d) => [d.name, d.exercises.length])).toEqual([['Push', 0], ['Legs', 1]])
})
