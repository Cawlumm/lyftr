import type { StorageAdapter } from '../storage'
import type { Program, Workout } from '../types'
import { applyProgramOp, editableProgram, sameProgramRow, sendProgramOp, setsDelta, type EditableProgram, type ProgramEditApi, type ProgramOp } from '../utils/programEdit'
import { applyWorkoutChange, editableWorkout, sameWorkoutRow, savesWhole, sendWorkoutChange, type EditableWorkout, type WorkoutChange, type WorkoutWrites } from '../utils/workoutEdit'
import { createEditQueues, type EditKind } from './editQueues'

// The second review of the kept changes.

const me = { user_id: 1, server_url: '' }
const tick = () => new Promise((r) => setTimeout(r, 5))
const offline = (): never => { throw new Error('Network Error') }
const refusal = { response: { status: 422, data: { error: 'too many', code: 'TOO_MANY_ROWS' } } }
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))

const phone = () => {
  let kept: string | null = null
  const fail = { reads: 0 }
  const storage: StorageAdapter = {
    get: async () => { if (fail.reads-- > 0) throw new Error('read failed'); return kept },
    set: async (_k, v) => { kept = v },
    remove: async () => { kept = null },
  }
  return { storage, fail, text: () => kept }
}

// ---- programs

const exercise = { id: 7, name: 'Bench', tracking_type: 'weight_reps' }
const stored = (id: number, weight: number) => ({ id, set_number: 1, target_reps: 5, target_weight: weight })
const program = (): Program => ({
  id: 3, name: 'PPL', notes: '', created_at: '', current_day_index: 0, done_day_ids: [],
  days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [{ id: 2, exercise_id: 7, exercise, notes: '', rest_seconds: 60, superset_group: null, sets: [stored(1, 100), stored(2, 100)] }] }],
}) as never

// A program server; another device writes straight into `held`.
function programServer() {
  const server = { held: program(), up: true, next: 100, lose: 0 }
  const need = () => { if (!server.up) offline() }
  const day = (id: number) => server.held.days.find((d) => d.id === id)!
  const change = (...ids: number[]) => copy({ program_id: 3, name: server.held.name, notes: '', current_day_index: 0, done_day_ids: [], day_ids: server.held.days.map((d) => d.id!), days: server.held.days.filter((d) => ids.includes(d.id!)) })
  const answer = () => { if (server.lose-- > 0) offline() }
  const api = {
    get: async () => { need(); return copy(server.held) },
    update: async (_id: number, data: { name: string; days: Program['days'] }) => {
      need()
      server.held = { ...server.held, name: data.name, days: data.days.map((d) => ({ ...d, id: d.id ?? server.next++, exercises: d.exercises.map((r) => ({ ...r, id: server.next++, exercise, sets: r.sets.map((s) => ({ ...s, id: server.next++ })) })) })) } as never
      answer()
      return copy(server.held)
    },
    updateDay: async (_id: number, dayId: number, data: object) => { need(); Object.assign(day(dayId), data); return change(dayId) },
    updateExercise: async (_id: number, dayId: number, rowId: number, data: { sets?: { id?: number }[] }) => {
      need()
      const row = day(dayId).exercises.find((r) => r.id === rowId)!
      if (data.sets) row.sets = data.sets.map((s) => ({ ...row.sets.find((o) => o.id === s.id), ...s, id: s.id ?? server.next++ })) as never
      answer()
      return change(dayId)
    },
    addDay: async (_id: number, data: { client_id: string; name: string; copy_of?: number }) => {
      need()
      const id = server.next++
      server.held.days.push({ id, client_id: data.client_id, name: data.name ?? '', order_index: 1, is_rest_day: false, exercises: data.copy_of ? copy(day(data.copy_of).exercises) : [] })
      return change(id)
    },
    addExercises: async () => { throw refusal },
    removeDay: async (_id: number, dayId: number) => { server.held.days = server.held.days.filter((d) => d.id !== dayId); return change() },
    resolveSuggestions: async (_id: number, data: { accept: number[] }) => {
      for (const s of server.held.days[0].exercises[0].sets) if (data.accept.includes(s.id!)) s.target_weight = 105
      return copy(server.held)
    },
  }
  return { server, api: api as never as ProgramEditApi }
}

async function programQueue(api: ProgramEditApi, parts: boolean, storage = phone().storage) {
  const queues = createEditQueues({
    storage,
    owner: () => me,
    kinds: {
      program: {
        apply: applyProgramOp, same: sameProgramRow, whole: (op: ProgramOp) => !parts && op.t !== 'resolve',
        read: async (_id: number, held: EditableProgram) => editableProgram(await api.get(3), held),
        send: (d: EditableProgram, op: ProgramOp) => sendProgramOp(api, d, op, parts),
      } as EditKind<EditableProgram, ProgramOp>,
    },
  })
  await queues.hydrated
  return { queues, q: queues.open<EditableProgram, ProgramOp>('program', 3, editableProgram(program()), parts)! }
}
const setReps = (p: EditableProgram, at: number, reps: number): ProgramOp => {
  const row = p.days[0].exercises[0]
  return { t: 'row', day: p.days[0].key, row: row.key, patch: {}, sets: setsDelta(row.sets, row.sets.map((s, i) => (i === at ? { ...s, target_reps: reps } : s)))! }
}
const weights = (p: Program) => p.days[0].exercises[0].sets.map((s) => [s.target_reps, s.target_weight])

it.each([['the one-part requests', true], ['an older server', false]])('keeps a tablet’s weight and added set when one set was changed (%s)', async (_name, parts) => {
  const { server, api } = programServer()
  const { queues, q } = await programQueue(api, parts)
  const change = setReps(q.state().view, 0, 8)
  server.up = false
  if (parts) { q.push(change); await q.settled() }
  // Meanwhile, on the tablet.
  const sets = server.held.days[0].exercises[0].sets
  sets[1] = { ...sets[1], target_weight: 140 }
  sets.push(stored(50, 150))
  server.up = true
  if (parts) await queues.flush()
  else { q.push(change); await q.settled() }
  expect(weights(server.held)).toEqual([[8, 100], [5, 140], [5, 150]])
})

it('keeps new weights accepted while a change of the sets waited', async () => {
  const { server, api } = programServer()
  const { queues, q } = await programQueue(api, true)
  server.up = false
  q.push(setReps(q.state().view, 0, 8))
  await q.settled()
  server.up = true
  await api.resolveSuggestions(3, { accept: [2], dismiss: [] })
  await queues.flush()
  expect(weights(server.held)).toEqual([[8, 100], [5, 105]])
})

it('adds a set once when the answer to adding it is lost', async () => {
  const { server, api } = programServer()
  const { queues, q } = await programQueue(api, true)
  const row = q.state().view.days[0].exercises[0]
  server.lose = 1
  q.push({ t: 'row', day: q.state().view.days[0].key, row: row.key, patch: {}, sets: setsDelta(row.sets, [...row.sets, { key: 'new', set_number: 3, target_reps: 3, target_weight: 120 }])! })
  await q.settled()
  await queues.flush()
  expect(server.held.days[0].exercises[0].sets).toHaveLength(3)
  expect(q.state()).toMatchObject({ pending: 0, failure: null })
})

it('does not say nothing changed after a lost answer to adding on an older server, and takes no more until it has read', async () => {
  const { server, api } = programServer()
  const { queues, q } = await programQueue(api, false)
  const day = q.state().view.days[0].key
  const row = { key: 'r', client_id: 'r', exercise_id: 7, exercise, sets: [], notes: '' }
  server.lose = 1
  const real = api.get
  let reads = 0
  api.get = async (id) => { if (reads++ > 0) offline(); return real(id) }
  q.push({ t: 'addRows', day, rows: [row as never] })
  await q.settled()
  expect(q.state().failure).toEqual({ edit: 'unsure' })
  q.push({ t: 'addRows', day, rows: [{ ...row, key: 'again', client_id: 'again' } as never] })
  q.dismiss()
  await q.settled()
  expect(q.state().failure).toEqual({ edit: 'unsure' })
  api.get = real
  await queues.flush()
  q.retry()
  await q.settled()
  expect(q.state().failure).toEqual({ edit: 'checked' })
  expect(q.state().view.days[0].exercises).toHaveLength(2)
  expect(server.held.days[0].exercises).toHaveLength(2)
})

it('drops nothing when a read of the phone’s storage fails', async () => {
  const { server, api } = programServer()
  const store = phone()
  const { queues, q } = await programQueue(api, true, store.storage)
  const day = q.state().view.days[0].key
  server.up = false
  q.push({ t: 'day', day, patch: { name: 'one' } })
  q.push({ t: 'day', day, patch: { name: 'two' } })
  await q.settled()
  await tick()
  store.fail.reads = 1
  q.push({ t: 'day', day, patch: { name: 'three' } })
  await q.settled()
  await tick()
  expect(q.state().pending).toBe(3)
  expect(store.text()).toContain('one')
  await queues.flush()
  await tick()
  expect(q.state().pending).toBe(3)
})

it('says so when storage cannot be read', async () => {
  const { server, api } = programServer()
  const store = phone()
  const { q } = await programQueue(api, true, store.storage)
  server.up = false
  store.fail.reads = 100
  q.push({ t: 'day', day: q.state().view.days[0].key, patch: { name: 'one' } })
  await q.settled()
  await tick()
  expect(q.state()).toMatchObject({ unsaved: true, pending: 1 })
})

it('keeps what waits when the server has gone back to an older version', async () => {
  const { server, api } = programServer()
  const store = phone()
  const queues = createEditQueues({
    storage: store.storage,
    owner: () => me,
    kinds: { program: { apply: applyProgramOp, same: sameProgramRow, whole: (_op: ProgramOp, parts: boolean) => !parts, send: (d: EditableProgram, op: ProgramOp, parts: boolean) => sendProgramOp(api, d, op, parts) } },
  })
  await queues.hydrated
  const q = queues.open<EditableProgram, ProgramOp>('program', 3, editableProgram(program()), true)!
  const day = q.state().view.days[0].key
  server.up = false
  for (const name of ['one', 'two', 'three']) q.push({ t: 'day', day, patch: { name } })
  await q.settled()
  await tick()
  const real = api.get
  api.get = async (id) => { queues.setParts('program', 3, false); return real(id) }
  server.up = true
  queues.setParts('program', 3, false)
  await q.settled()
  await tick()
  expect(server.held.days[0].name).toBe('three')
})

it('copies a day in the server’s one request, and takes back a day whose exercises are refused', async () => {
  const { server, api } = programServer()
  const { q } = await programQueue(api, true)
  const row = { key: 'r', client_id: 'r', exercise_id: 7, exercise, sets: [], notes: '' }
  q.push({ t: 'addDay', day: { key: 'c', client_id: 'c', order_index: 1, is_rest_day: false, name: 'Copy', exercises: [row as never] }, at: 1, copyOf: 1 })
  await q.settled()
  expect(server.held.days[1].exercises).toHaveLength(1)
  q.push({ t: 'addDay', day: { key: 'd', client_id: 'd', order_index: 2, is_rest_day: false, name: 'Legs', exercises: [row as never] }, at: 2 })
  await q.settled()
  expect(server.held.days.map((d) => d.name)).toEqual(['Push', 'Copy'])
  expect(q.state().failure).toBeTruthy()
})

// ---- what was discarded, what cannot wait, and the list of refusals

type Doc = { name: string }
type Change = { t: string; name: string }
function plain(send: (d: Doc, c: Change) => Promise<Doc>, whole = false, parts: boolean | undefined = true) {
  const queues = createEditQueues({
    storage: phone().storage,
    owner: () => me,
    kinds: { program: { apply: (_d: Doc, c: Change) => ({ name: c.name }), send, same: () => false, whole: () => whole } },
  })
  return { queues, open: () => queues.open<Doc, Change>('program', 3, { name: 'PPL' }, parts)! }
}

it.each([['fails', { response: { status: 500 } }], ['is refused', refusal]])('leaves nothing behind a discarded change that then %s', async (_name, err) => {
  let release!: () => void
  const app = plain(() => new Promise((_resolve, reject) => { release = () => reject(err) }))
  await app.queues.hydrated
  const q = app.open()
  q.push({ t: 'n', name: 'a' })
  await tick()
  q.discard()
  release()
  await q.settled()
  expect(q.state()).toMatchObject({ pending: 0, waiting: false, failure: null })
})

it('does not say a change waits on the phone when it cannot be kept and the server has not said what it takes', async () => {
  const app = plain(async () => offline(), true, undefined)
  await app.queues.hydrated
  const q = app.open()
  q.push({ t: 'n', name: 'a' })
  await q.settled()
  expect(q.state()).toMatchObject({ pending: 0, waiting: false, failure: { edit: 'signal' } })
})

it('names a refusal by the document’s name of now', async () => {
  const app = plain(async () => { throw refusal })
  await app.queues.hydrated
  const q = app.open()
  q.push({ t: 'n', name: 'a' })
  await q.settled()
  expect(app.queues.refused()[0].name).toBe('PPL')
  q.adopt({ name: 'Upper' })
  expect(app.queues.refused()[0].name).toBe('Upper')
})

// ---- a finished workout

const workout = () => ({ id: 5, name: 'Push', notes: '', duration: 60, started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0, created_at: '', exercises: [{ id: 11, exercise_id: 7, exercise, notes: '', sets: [{ id: 1, set_number: 1, reps: 5, weight: 100 }] }] }) as never as Workout

it('adds an exercise once when the answer is lost: says it could not tell, then what is saved', async () => {
  const server = { held: workout(), lose: 1, reading: true }
  const api = {
    get: async () => { if (!server.reading) offline(); return copy(server.held) },
    update: async (_id: number, data: { exercises: object[] }) => {
      server.held = { ...server.held, ...data, exercises: data.exercises.map((e, i) => ({ ...e, id: 90 + i, exercise })) } as never
      if (server.lose-- > 0) { server.reading = false; offline() }
      return copy(server.held)
    },
  } as never as WorkoutWrites
  const queues = createEditQueues({
    storage: phone().storage,
    owner: () => me,
    kinds: {
      workout: {
        apply: applyWorkoutChange, same: sameWorkoutRow, whole: savesWhole,
        read: async (_id: number, held: EditableWorkout) => editableWorkout(await api.get(5), held),
        send: (d: EditableWorkout, c: WorkoutChange, parts: boolean) => sendWorkoutChange(api, d, c, parts),
      } as EditKind<EditableWorkout, WorkoutChange>,
    },
  })
  await queues.hydrated
  const q = queues.open<EditableWorkout, WorkoutChange>('workout', 5, editableWorkout(workout()), true)!
  const add = (key: string): WorkoutChange => ({ t: 'addExercise', at: 1, row: { key, exercise_id: 7, exercise: exercise as never, sets: [] } })
  q.push(add('x'))
  await q.settled()
  expect(q.state().failure).toEqual({ edit: 'unsure' })
  q.push(add('y'))
  await q.settled()
  server.reading = true
  q.retry()
  await q.settled()
  expect(q.state().failure).toEqual({ edit: 'checked' })
  expect(server.held.exercises).toHaveLength(2)
  expect(q.state().view.exercises).toHaveLength(2)
})
