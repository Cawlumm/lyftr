import type { Workout } from '../types'
import { workoutDay } from './dateUtils'
import {
  applyWorkoutChange, applyWorkoutField, editableWorkout, movedToDay, sendWorkoutChange, sendWorkoutField, sessionFromWorkout,
  splitWorkoutChange, undoOfWorkoutChange, workoutUpdateRequest, type EditableWorkout, type WorkoutChange,
} from './workoutEdit'

const set = (id: number, weight: number, extra = {}) => ({ id, set_number: 1, reps: 8, weight, duration: 0, distance: 0, rpe: 0, is_warmup: false, ...extra })
const raw: Workout = {
  id: 5, name: 'Push A', notes: 'fine', duration: 2880, started_at: '2026-03-10T23:30:00Z', tz_offset_minutes: -240, created_at: '',
  exercises: [
    { id: 1, exercise_id: 11, exercise: { id: 11 } as never, notes: '', rest_seconds: 120, superset_group: 1, sets: [set(101, 185.188), set(102, 190, { set_number: 2, rpe: 8 })] },
    { id: 2, exercise_id: 12, exercise: { id: 12 } as never, notes: 'slow', rest_seconds: 60, superset_group: 1, sets: [set(201, 50, { is_warmup: true })] },
  ],
}
const doc = () => editableWorkout(raw)
const weights = (w: EditableWorkout) => w.exercises.map((e) => e.sets.map((s) => s.weight))

const changes: [string, WorkoutChange][] = [
  ['a name', { t: 'info', patch: { name: 'Pull' } }],
  ['a weight', { t: 'set', ex: 'e1', set: 's101', patch: { weight: 200, rpe: 9 } }],
  ['a set added', { t: 'addSet', ex: 'e1', key: 'new', values: { reps: 5, weight: 100 }, at: 1 }],
  ['a set removed', { t: 'removeSet', ex: 'e1', set: 's101' }],
  ['an exercise removed', { t: 'removeExercise', ex: 'e1' }],
  ['an exercise added', { t: 'addExercise', row: { key: 'n', exercise_id: 13, exercise: {} as never, sets: [] }, at: 2 }],
  ['a new order', { t: 'rows', rows: [{ key: 'e2', group: null }, { key: 'e1', group: null }] }],
  ['a rest and a note', { t: 'exercise', ex: 'e2', patch: { rest_seconds: 90, notes: 'fast' } }],
]

it.each(changes)('Undo takes back %s', (_name, change) => {
  const before = doc()
  const after = applyWorkoutChange(before, change)
  expect(after).not.toEqual(before)
  const back = applyWorkoutChange(after, undoOfWorkoutChange(before, change)!)
  // The same rows with the same values; a set brought back is a new row on the server.
  expect(workoutUpdateRequest(back)).toEqual(workoutUpdateRequest(before))
})

it('sends a set where it was, under a new client_id, to undo its removal', () => {
  const undo = undoOfWorkoutChange(doc(), { t: 'removeSet', ex: 'e1', set: 's102' }) as Extract<WorkoutChange, { t: 'addSet' }>
  expect(undo).toMatchObject({ t: 'addSet', at: 1, values: { weight: 190, rpe: 8 } })
  expect(undo.key).toMatch(/^[0-9a-f]{8}-/)
})

it('sends the whole workout with its stored values, so an untouched weight is not rounded', () => {
  const req = workoutUpdateRequest(doc())
  expect(req.exercises[0]).toMatchObject({ superset_group: 1, rest_seconds: 120, sets: [{ weight: 185.188 }, { weight: 190, rpe: 8 }] })
  expect(req.exercises[1].sets[0]).toMatchObject({ is_warmup: true })
  expect(req).toMatchObject({ tz_offset_minutes: -240, notes: 'fine', duration: 2880 })
})

it("moves a workout by days from its own day, whoever is reading", () => {
  // 7:30 in the evening at UTC-4: the 10th there, whatever this machine says.
  expect(workoutDay(raw)).toBe('2026-03-10')
  expect(movedToDay(raw, '2026-03-08')).toBe('2026-03-08T23:30:00.000Z')
})

const api = () => ({
  updateInfo: jest.fn(async (_id, data) => ({ ...raw, exercises: undefined, ...data })),
  addSet: jest.fn(async () => ({ workout_id: 5, workout_exercise_id: 1, sets: [set(101, 185.188), { ...set(300, 100), client_id: 'new' }, set(102, 190)] })),
  updateSet: jest.fn(async () => ({ workout_id: 5, workout_exercise_id: 1, sets: [set(101, 200), set(102, 190)] })),
  removeSet: jest.fn(async () => ({ workout_id: 5, workout_exercise_id: 0, sets: [] })),
  update: jest.fn(async (_id, data) => ({
    ...raw, ...data,
    exercises: data.exercises.map((e: any, i: number) => ({ ...e, id: 900 + i, exercise: {}, sets: e.sets.map((s: any, j: number) => ({ ...s, id: 1000 + i * 10 + j })) })),
  })),
}) as any

it('names a row by the client_id it was added with, else its id, never by its place', () => {
  const read = editableWorkout({ ...raw, exercises: [{ ...raw.exercises[0], sets: [set(102, 190), { ...set(300, 1), client_id: 'mine' }] }] })
  expect(read.exercises[0].sets.map((s) => s.key)).toEqual(['s102', 'mine'])
})

it('makes a change that may wait out of a finished set the server has, and of nothing else', () => {
  expect(splitWorkoutChange(doc(), { t: 'set', ex: 'e1', set: 's101', patch: { reps: 3 } })).toEqual({ fields: [{ t: 'set', set: 101, patch: { reps: 3 } }], rest: null })
  expect(splitWorkoutChange(doc(), { t: 'info', patch: { name: 'Pull' } }).rest).toBeNull()
  for (const [, c] of changes.filter(([, c]) => c.t !== 'info' && c.t !== 'set')) {
    expect(splitWorkoutChange(doc(), c)).toEqual({ fields: [], rest: c })
  }
})

it('sends a waiting set to its own id, whatever stands before it now', async () => {
  const a = api()
  const field = { t: 'set', set: 102, patch: { weight: 190 } } as const
  expect(weights(applyWorkoutField(doc(), field))[0]).toEqual([185.188, 190])
  await sendWorkoutField(a, doc(), field)
  expect(a.updateSet).toHaveBeenCalledWith(5, 102, { weight: 190 })
})

it('asks for one part where the server can', async () => {
  const a = api()
  const added = await sendWorkoutChange(a, doc(), { t: 'addSet', ex: 'e1', key: 'new', values: { weight: 100 }, at: 1 }, true)
  expect(a.addSet).toHaveBeenCalledWith(5, 1, { weight: 100, client_id: 'new', set_number: 2 })
  expect(added.exercises[0].sets.map((s) => [s.key, s.id])).toEqual([['s101', 101], ['new', 300], ['s102', 102]])
  expect(a.update).not.toHaveBeenCalled()
})

it('saves everything to an older server, and a whole exercise on any', async () => {
  const a = api()
  const once = await sendWorkoutChange(a, doc(), { t: 'set', ex: 'e1', set: 's101', patch: { weight: 200 } }, false)
  expect(once.exercises[0].id).toBe(900)
  await sendWorkoutChange(a, doc(), { t: 'removeExercise', ex: 'e2' }, true)
  expect(a.update).toHaveBeenCalledTimes(2)
  expect(a.update.mock.calls[1][1].exercises).toHaveLength(1)
})

it('says so, and sends nothing, for a row that is not there', async () => {
  const a = api()
  await expect(sendWorkoutChange(a, doc(), { t: 'set', ex: 'e1', set: 'gone', patch: { reps: 1 } }, true)).rejects.toMatchObject({ edit: 'row' })
  expect(a.updateSet).not.toHaveBeenCalled()
})

it('does a workout again with its sets as targets and nothing ticked', () => {
  const session = sessionFromWorkout(doc())
  expect(session[0].sets[1]).toMatchObject({ set_number: 2, target_weight: 190, actual_weight: 190, completed: false })
  expect(session[1].sets[0].is_warmup).toBe(true)
  expect(session[0].superset_group).toBe(1)
})

it('sends a new order, superset, rest or note with everything, having no request of its own', async () => {
  const a = api()
  const moved = await sendWorkoutChange(a, doc(), { t: 'rows', rows: [{ key: 'e2', group: null }, { key: 'e1', group: null }] }, true)
  expect(a.update.mock.calls[0][1].exercises.map((e: { exercise_id: number; superset_group: number | null }) => [e.exercise_id, e.superset_group]))
    .toEqual([[12, null], [11, null]])
  expect(moved.exercises.map((e) => e.exercise_id)).toEqual([12, 11])
})
