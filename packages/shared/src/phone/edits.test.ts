// A write the person did not make must never beat one they did (docs/guides/sync.md). Every call that
// writes is made here on a phone with a little of everything, and only the documents it is about may
// take a new moment. A new call has to be put in one of the lists.
import type { Doc } from './store'
import { createPhone } from './client'
import { Store } from './store'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

const temp = tempDir()
const START = Date.parse('2026-03-04T05:06:07.000Z')
const DAY = { logged_on: '2026-03-04', logged_at: '2026-03-04T04:00:00.000Z' }
const rice = { name: 'My rice', calories: 200, protein: 4, carbs: 44, fat: 1, meal: 'lunch', servings: 1 }
const lift = (weight: number, more: object = {}) => [{ exercise_id: 2, sets: [{ set_number: 1, reps: 8, weight, ...more }] }]

const NO_FILES = { add: async () => {}, keep: async () => {}, find: async () => null, part: () => null, remove: async () => {}, ids: async () => [], clear: async () => {} }

async function filled() {
  const path = temp(`${Math.random()}.db`)
  const clock = { at: START }
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1', now: () => new Date(clock.at), photoFiles: NO_FILES })
  phone.photos.allow(true)
  await phone.start()
  const api = { ...phone.backend({ onHistoryChanged: () => {} }), weeks: phone.weeks } as any
  await api.userAPI.updateSettings({ weight_unit: 'kg', onboarding_done: true })
  const mine = await api.exerciseAPI.create({ name: 'Wall Sit', muscle_group: 'quadriceps', equipment: 'body-only', category: 'strength', tracking_type: 'time' })
  await api.exerciseAPI.uploadPhoto(mine.id, {})
  await api.exerciseAPI.setTrackingType(1, 'reps')
  const target = [{ set_number: 1, target_reps: 8, target_weight: 50 }]
  const made = await api.programAPI.create({ name: 'Push', days: [
    { name: 'A', exercises: [{ exercise_id: 2, sets: target }, { exercise_id: 3, sets: target }, { exercise_id: 4, sets: target }] },
    { name: 'B', exercises: [{ exercise_id: 3, sets: target }] }, { name: 'C', exercises: [{ exercise_id: 3, sets: target }] },
  ] })
  const other = await api.programAPI.create({ name: 'Other', days: [{ name: 'A', exercises: lift(1) }] })
  await api.programAPI.removeExercise(made.id, made.days[0].id, made.days[0].exercises[2].id)
  await api.programAPI.removeDay(made.id, made.days[2].id)
  const program = await api.programAPI.get(made.id)
  const [a, b] = program.days
  const set = a.exercises[0].sets[0].id
  const workout = await api.workoutAPI.create({ name: 'Monday', ...day(0), program_id: made.id, program_day_id: a.id, exercises: lift(60, { program_set_id: set }) })
  await api.workoutAPI.create({ name: 'Tuesday', ...day(1), program_id: made.id, program_day_id: b.id, exercises: lift(50) })
  await api.workoutAPI.create({ name: 'Third', ...day(2), program_id: made.id, program_day_id: made.days[2].id, exercises: lift(50) })
  const weight = await api.weightAPI.log({ weight: 180, ...DAY })
  await api.weightAPI.log({ weight: 181, logged_on: '2026-03-03', logged_at: '2026-03-03T04:00:00.000Z' })
  const food = await api.foodAPI.log({ ...rice, own: true })
  const saved = await api.savedFoodsAPI.create({ name: 'Toast', calories: 80 })
  const own = (await api.foodAPI.usual('2026-03-04', 12)).own[0]
  const docs = async () => {
    const store = new Store(nodeSource(path))
    const all = new Map((await store.read((tx) => tx.every())).map((d) => [d.uid, d as Doc<any>]))
    await store.close()
    return all
  }
  const pause = await phone.weeks.savePause({ from: '2026-02-02' })
  clock.at += 86_400_000
  return { pause, api, phone, docs, clock, mine, program, removed: { row: made.days[0].exercises[2].id, day: made.days[2].id }, other, a, b, set, workout, weight, food, saved, own }
}
function day(n: number) { return { started_at: new Date(START - n * 86_400_000).toISOString(), duration: 60 } }
type World = Awaited<ReturnType<typeof filled>>

const step = (w: World) => ({ weight: 70, reps: 8, set_number: 1, program_set_id: w.set })
/** The call, the kinds of the documents it is about (one of each), and the call itself. */
const WRITES: [string, string[], (w: World) => Promise<unknown>][] = [
  ['keptAPI.put', ['goal'], (w) => w.api.keptAPI.put([{ uid: 'goal-c-why', kind: 'goal', day: null, body: { part: 'choice', field: 'why', value: 'fun' } }])],
  ['userAPI.updateSettings', ['settings'], (w) => w.api.userAPI.updateSettings({ weight_unit: 'lbs' })],
  ['userAPI.updateSettings', [], (w) => w.api.userAPI.updateSettings({ timezone: 'Asia/Tokyo' })],
  // Fewer days: the week before keeps the old number, which follows from the change.
  ['userAPI.updateSettings', ['settings', 'week_number', 'week_number'], (w) => w.api.userAPI.updateSettings({ days_per_week: 2 })],
  ['exerciseAPI.create', ['exercise'], (w) => w.api.exerciseAPI.create({ name: 'Yoke', muscle_group: 'chest', equipment: 'other', category: 'strength', tracking_type: 'time' })],
  ['exerciseAPI.update', ['exercise'], (w) => w.api.exerciseAPI.update(w.mine.id, { name: 'Wall', muscle_group: 'chest', equipment: 'other', category: 'strength', tracking_type: 'time' })],
  ['exerciseAPI.archive', ['exercise'], (w) => w.api.exerciseAPI.archive(w.mine.id)],
  ['exerciseAPI.unarchive', [], (w) => w.api.exerciseAPI.unarchive(w.mine.id)],
  ['exerciseAPI.uploadPhoto', ['photo'], (w) => w.api.exerciseAPI.uploadPhoto(w.mine.id, {})],
  ['exerciseAPI.deletePhoto', ['photo'], (w) => w.api.exerciseAPI.deletePhoto(w.mine.id)],
  ['exerciseAPI.setTrackingType', ['tracking'], (w) => w.api.exerciseAPI.setTrackingType(3, 'reps')],
  ['exerciseAPI.clearTrackingType', ['tracking'], (w) => w.api.exerciseAPI.clearTrackingType(1)],
  ['programAPI.create', ['program'], (w) => w.api.programAPI.create({ name: 'New', days: [{ name: 'A', exercises: [] }] })],
  ['programAPI.createStarter', ['program'], (w) => w.api.programAPI.createStarter({ client_id: '99999999-9999-4999-8999-000000000001', goal: 'build_muscle', experience: 'some', days_per_week: 3, equipment: ['barbell', 'dumbbell'] })],
  ['programAPI.update', ['program'], (w) => w.api.programAPI.update(w.program.id, { name: 'New', day_ids_known: true, days: [w.b] })],
  ['programAPI.delete', ['program'], (w) => w.api.programAPI.delete(w.program.id)],
  ['programAPI.resolveSuggestions', ['program'], (w) => w.api.programAPI.resolveSuggestions(w.program.id, { accept: [w.set], dismiss: [] })],
  ['programAPI.updateInfo', ['program'], (w) => w.api.programAPI.updateInfo(w.program.id, { name: 'New' })],
  ['programAPI.updateInfo', [], (w) => w.api.programAPI.updateInfo(w.program.id, { name: 'Push' })],
  ['programAPI.orderDays', ['program'], (w) => w.api.programAPI.orderDays(w.program.id, [w.b.id, w.a.id])],
  ['programAPI.addDay', ['program'], (w) => w.api.programAPI.addDay(w.program.id, { name: 'New' })],
  ['programAPI.updateDay', ['program'], (w) => w.api.programAPI.updateDay(w.program.id, w.a.id, { name: 'New' })],
  ['programAPI.removeDay', ['program'], (w) => w.api.programAPI.removeDay(w.program.id, w.a.id)],
  // More than 30 days after a day was removed the next change clears it, and its workouts lose it.
  ['programAPI.updateInfo', ['program'], (w) => { w.clock.at += 40 * 86_400_000; return w.api.programAPI.updateInfo(w.program.id, { name: 'New' }) }],
  ['programAPI.restoreDay', ['program'], (w) => w.api.programAPI.restoreDay(w.program.id, w.removed.day)],
  ['programAPI.addExercises', ['program'], (w) => w.api.programAPI.addExercises(w.program.id, w.a.id, { exercises: [{ exercise_id: 5 }] })],
  ['programAPI.updateExercise', ['program'], (w) => w.api.programAPI.updateExercise(w.program.id, w.a.id, w.a.exercises[0].id, { notes: 'slow' })],
  ['programAPI.removeExercise', ['program'], (w) => w.api.programAPI.removeExercise(w.program.id, w.a.id, w.a.exercises[0].id)],
  ['programAPI.restoreExercise', ['program'], (w) => w.api.programAPI.restoreExercise(w.program.id, w.a.id, w.removed.row)],
  ['programAPI.orderExercises', ['program'], (w) => w.api.programAPI.orderExercises(w.program.id, w.a.id, w.a.exercises.map((e: any) => ({ id: e.id, superset_group: null })).reverse())],
  ['workoutAPI.create', ['workout'], (w) => w.api.workoutAPI.create({ name: 'Better', ...day(-1), program_id: w.program.id, program_day_id: w.a.id, exercises: [{ exercise_id: 2, sets: [step(w)] }] })],
  ['workoutAPI.update', ['workout'], (w) => w.api.workoutAPI.update(w.workout.id, { name: 'New', ...day(0), exercises: [{ exercise_id: 2, sets: [step(w)] }] })],
  ['workoutAPI.updateInfo', ['workout'], (w) => w.api.workoutAPI.updateInfo(w.workout.id, { name: 'New' })],
  ['workoutAPI.addSet', ['workout'], (w) => w.api.workoutAPI.addSet(w.workout.id, w.workout.exercises[0].id, { reps: 5, weight: 90 })],
  ['workoutAPI.updateSet', ['workout'], (w) => w.api.workoutAPI.updateSet(w.workout.id, w.workout.exercises[0].sets[0].id, { reps: 12 })],
  ['workoutAPI.removeSet', ['workout'], (w) => w.api.workoutAPI.removeSet(w.workout.id, w.workout.exercises[0].sets[0].id)],
  ['workoutAPI.delete', ['workout'], (w) => w.api.workoutAPI.delete(w.workout.id)],
  ['weightAPI.log', ['weight'], (w) => w.api.weightAPI.log({ weight: 170, ...DAY })],
  ['weightAPI.update', ['weight'], (w) => w.api.weightAPI.update(w.weight.id, { weight: 170, ...DAY })],
  // Moved onto a day that has one: that one goes, and the person moved it there.
  ['weightAPI.update', ['weight', 'weight'], (w) => w.api.weightAPI.update(w.weight.id, { weight: 170, logged_on: '2026-03-03', logged_at: '2026-03-03T05:00:00.000Z' })],
  ['weightAPI.delete', ['weight'], (w) => w.api.weightAPI.delete(w.weight.id)],
  // The own food only follows from the entry.
  ['foodAPI.log', ['food', 'own_food derived'], (w) => w.api.foodAPI.log({ ...rice, calories: 210 })],
  ['foodAPI.log', ['food', 'own_food'], (w) => w.api.foodAPI.log({ ...rice, calories: 210, own: true })],
  ['foodAPI.update', ['food'], (w) => w.api.foodAPI.update(w.food.id, { ...rice, calories: 210 })],
  ['foodAPI.delete', ['food'], (w) => w.api.foodAPI.delete(w.food.id)],
  ['foodAPI.deleteOwn', ['own_food'], (w) => w.api.foodAPI.deleteOwn(w.own.id)],
  ['savedFoodsAPI.create', ['favourite'], (w) => w.api.savedFoodsAPI.create({ name: 'Jam', calories: 50 })],
  ['savedFoodsAPI.delete', ['favourite'], (w) => w.api.savedFoodsAPI.delete(w.saved.id)],
  ['weeks.savePause', ['pause'], (w) => w.api.weeks.savePause({ from: '2026-03-01' })],
  ['weeks.savePause', ['pause'], (w) => w.api.weeks.savePause({ uid: w.pause, from: '2026-02-02', to: '2026-02-09' })],
  ['weeks.savePause', [], (w) => w.api.weeks.savePause({ uid: w.pause, from: '2026-02-02' })],
  ['weeks.saveChanges', ['week_change'], (w) => w.api.weeks.saveChanges(w.program.id, [{ from: '2026-03-04', to: '2026-03-08', kind: [], days: [] }])],
  // Its own changes again, and nothing new.
  ['weeks.saveChanges', [], async (w) => w.api.weeks.saveChanges(w.program.id, (await w.api.weeks.changes()).programs[w.program.id] ?? [])],
  ['weeks.removePause', ['pause'], (w) => w.api.weeks.removePause(w.pause)],
]
const READS = new Set([
  'userAPI.me', 'userAPI.getSettings', 'exerciseAPI.list', 'exerciseAPI.get', 'exerciseAPI.photo', 'programAPI.list', 'programAPI.get', 'programAPI.rounds',
  'workoutAPI.list', 'workoutAPI.get', 'workoutAPI.summaries', 'workoutAPI.summary', 'weightAPI.list', 'weightAPI.get', 'weightAPI.stats',
  'foodAPI.list', 'foodAPI.get', 'foodAPI.stats', 'foodAPI.history', 'foodAPI.usual', 'foodAPI.search', 'foodAPI.barcode', 'savedFoodsAPI.list', 'statsAPI.year', 'statsAPI.progress', 'exportAPI.download', 'weeks.held', 'weeks.changes', 'keptAPI.list',
])

/** Not on the phone, each answers with a refusal. */
const ABSENT = new Set([
  'userAPI.deleteAccount', 'userAPI.changeEmail', 'userAPI.changePassword', 'userAPI.signInMethods', 'userAPI.grant', 'exerciseAPI.usage', 'exerciseAPI.merge',
  'exerciseAPI.cacheStatus', 'exerciseAPI.refreshCache',
  'importAPI.preview', 'importAPI.run',
])

/** The kinds of what took a new moment. The next one after what it replaces is that of `derive`, as the
 *  clock is a day further on. */
const edited = (before: Map<string, Doc<any>>, after: Map<string, Doc<any>>) => [...after.values()].filter((d) => {
  const was = before.get(d.uid)
  return d.edited_at !== was?.edited_at
}).map((d) => (before.has(d.uid) && Date.parse(d.edited_at) === Date.parse(before.get(d.uid)!.edited_at) + 1 ? `${d.kind} derived` : d.kind)).sort()

it.each(WRITES)('%s edits only %j', async (_name, kinds, act) => {
  const world = await filled()
  const before = await world.docs()
  await act(world)
  expect(edited(before, await world.docs())).toEqual([...kinds].sort())
})

it('has every call of the phone in a list', async () => {
  const { api } = await filled()
  const listed = new Set([...WRITES.map(([name]) => name), ...READS, ...ABSENT])
  const reads = /^(get|last)|^bests$/
  const calls = Object.entries(api as Record<string, object>).flatMap(([group, of]) =>
    Object.keys(of).filter((name) => !reads.test(name) && typeof (of as any)[name] === 'function').map((name) => `${group}.${name}`))
  for (const name of ABSENT) {
    const [group, call] = name.split('.')
    await expect(Promise.resolve().then(() => api[group][call](1, {}))).rejects.toBeTruthy()
  }
  expect(calls.filter((name) => !listed.has(name))).toEqual([])
})
