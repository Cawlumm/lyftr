// A plan with no weights takes the first ones lifted, without asking. On the phone they stay with the
// workout that lifted them (offers.ts), so what a person types in the program is never written over.
import type { Backend } from '../backend'
import { createPhone } from './client'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { syncServer } from './testing/syncServer'
import { tempDir } from './testing/temp'

const temp = tempDir()
let made = 0
const clock = { at: Date.parse('2026-03-04T05:06:07.000Z') }
beforeEach(() => { clock.at = Date.parse('2026-03-04T05:06:07.000Z') })

async function phone() {
  const built = createPhone({ source: nodeSource(temp(`p${++made}.db`)), catalogue: () => catalogue, version: '1', now: () => new Date(clock.at) })
  await built.start()
  return { sync: built.sync, api: built.backend({ onHistoryChanged: () => {} }) as Backend }
}

const sets = (...weights: number[]) => weights.map((target_weight, i) => ({ set_number: i + 1, target_reps: 8, target_weight }))
// The same exercise twice, and a second one with a weight somebody typed.
const plan = {
  name: 'P', days: [{ name: 'A', is_rest_day: false, exercises: [
    { exercise_id: 2, sets: sets(0, 0) },
    { exercise_id: 2, sets: sets(0) },
    { exercise_id: 3, sets: sets(45) },
    { exercise_id: 4, sets: sets(0) },
  ] }],
} as any

async function planned(api: Backend) {
  const program = await api.programAPI.create(plan)
  const day = program.days![0]
  const read = async () => (await api.programAPI.get(program.id)).days![0].exercises!.map((e) => e.sets)
  /** Logs `[weight, reps]` against each of the plan's sets in order; null leaves one out. */
  const log = async (...lifted: ([number, number] | null)[]) => {
    clock.at += 60_000
    let at = 0
    return api.workoutAPI.create({
      name: 'W', started_at: new Date(clock.at).toISOString(), duration: 60, program_id: program.id, program_day_id: day.id,
      exercises: day.exercises!.map((e) => ({
        exercise_id: e.exercise_id,
        sets: e.sets!.flatMap((s) => {
          const got = lifted[at++]
          return got ? [{ set_number: s.set_number, weight: got[0], reps: got[1], program_set_id: s.id }] : []
        }),
      })),
    } as any)
  }
  return { program, day, read, log }
}

const weights = (rows: { target_weight: number; suggested_weight?: number }[][]) =>
  rows.map((r) => r.map((s) => (s.suggested_weight == null ? s.target_weight : `${s.target_weight}~${s.suggested_weight}`)))

it('writes each set its own first weight, once, and leaves a typed one and a bodyweight one', async () => {
  const { api } = await phone()
  const { read, log } = await planned(api)
  const first = await log([50, 6], [55, 8], [30, 8], [40, 8], [0, 12])
  // Only the typed weight's reps and the bodyweight set's are left to ask about, never a first weight.
  expect(weights(await read())).toEqual([[50, 55], [30], [45], ['0~0']])
  // The plan's reps stay: only the weight was missing.
  expect((await read())[0][0]).toMatchObject({ target_weight: 50, target_reps: 8 })
  expect(first.progression).toMatchObject({ count: 1 })

  // More than what was written in is asked about, and changes nothing by itself.
  await log([60, 8], [50, 8], null, null, null)
  expect(weights(await read())).toEqual([['50~60', 55], [30], [45], ['0~0']])
})

it('writes nothing for a set done with no weight, and takes the first weight that comes', async () => {
  const { api } = await phone()
  const { read, log } = await planned(api)
  await log([0, 8], null, null, null, null)
  expect(weights(await read())[0]).toEqual([0, 0])
  await log([20, 8], null, null, null, null)
  expect(weights(await read())[0]).toEqual([20, 0])
})

it('takes the weight away again with the workout it came from', async () => {
  const { api } = await phone()
  const { read, log } = await planned(api)
  const done = await log([50, 8], null, null, null, null)
  await api.workoutAPI.delete(done.id)
  expect(weights(await read())[0]).toEqual([0, 0])
})

it('keeps a weight typed or taken away over what was lifted, and an unrelated edit writes none', async () => {
  const { api } = await phone()
  const { program, day, read, log } = await planned(api)
  const done = await log([50, 8], [55, 8], null, null, null)
  const [row] = (await api.programAPI.get(program.id)).days![0].exercises!

  await api.programAPI.updateInfo(program.id, { name: 'Renamed' })
  await api.programAPI.updateExercise(program.id, day.id!, row.id!, { rest_seconds: 120 })
  expect(weights(await read())[0]).toEqual([50, 55])

  // One typed lower, one cleared.
  await api.programAPI.updateExercise(program.id, day.id!, row.id!, {
    sets: [{ id: row.sets![0].id, target_reps: 8, target_weight: 40 }, { id: row.sets![1].id, target_reps: 8, target_weight: 0 }],
  } as any)
  expect(weights(await read())[0]).toEqual([40, 0])

  // The ones nobody touched were not stored by those edits: they still go with their workout.
  await api.workoutAPI.delete(done.id)
  expect(weights(await read())[0]).toEqual([40, 0])
})

it('offers nothing on a weight taken away, however it is lifted again', async () => {
  const { api } = await phone()
  const { program, day, read, log } = await planned(api)
  await log([50, 8], null, null, null, null)
  const [row] = (await api.programAPI.get(program.id)).days![0].exercises!
  // A beat that waits for an answer goes with the weight it beat.
  await log([60, 8], null, null, null, null)
  await api.programAPI.updateExercise(program.id, day.id!, row.id!, {
    sets: row.sets!.map((s) => ({ id: s.id, target_reps: 8, target_weight: 0 })),
  } as any)
  await log([65, 8], null, null, null, null)
  const [set] = (await read())[0]
  expect(set.target_weight).toBe(0)
  expect(set.suggested_weight).toBeUndefined()
  expect(set.suggested_reps).toBeUndefined()
})

it('gives another phone the same weights through sync', async () => {
  const server = syncServer()
  const a = await phone()
  const b = await phone()
  const { read, log } = await planned(a.api)
  await log([50, 8], null, null, null, null)
  const visit = (p: typeof a) => { clock.at += 1000; return p.sync.run('me', server.send) }
  await visit(a)
  await visit(b)
  const [theirs] = await b.api.programAPI.list()
  expect(weights(theirs.days![0].exercises!.map((e) => e.sets!))[0]).toEqual([50, 0])
  expect(weights(await read())[0]).toEqual([50, 0])
})

/** The workout with `weight` on its first set, saved as an edit saves it. */
const corrected = (w: any, weight: number) => ({
  ...w,
  exercises: w.exercises.map((e: any, i: number) => ({ ...e, sets: e.sets.map((s: any, j: number) => (i + j === 0 ? { ...s, weight } : s)) })),
})

it('belongs to the workout that wrote it: corrected, the plan follows; deleted, the next one says', async () => {
  const { api } = await phone()
  const { read, log } = await planned(api)
  const typo = await log([500, 8], null, null, null, null)
  const next = await log([55, 8], null, null, null, null)
  expect(weights(await read())[0][0]).toBe(500)

  await api.workoutAPI.update(typo.id, corrected(typo, 50))
  expect(weights(await read())[0][0]).toBe(50)
  const saved = await api.workoutAPI.get(typo.id)
  await api.workoutAPI.updateSet(typo.id, saved.exercises![0].sets[0].id!, { weight: 45 })
  expect(weights(await read())[0][0]).toBe(45)

  await api.workoutAPI.delete(typo.id)
  expect(weights(await read())[0][0]).toBe(55)
  await api.workoutAPI.delete(next.id)
  expect(weights(await read())[0][0]).toBe(0)
})

it('is the person\'s once they take an increase', async () => {
  const { api } = await phone()
  const { program, read, log } = await planned(api)
  const first = await log([50, 8], null, null, null, null)
  await log([55, 8], null, null, null, null)
  const set = (await read())[0][0]
  await api.programAPI.resolveSuggestions(program.id, { accept: [set.id!], dismiss: [] })
  await api.workoutAPI.delete(first.id)
  expect(weights(await read())[0][0]).toBe(55)
})

it('stays with its workout when a suggestion on it is turned down', async () => {
  const { api } = await phone()
  const { program, read, log } = await planned(api)
  const first = await log([50, 8], null, null, null, null)
  await log([55, 8], null, null, null, null)
  await api.programAPI.resolveSuggestions(program.id, { accept: [], dismiss: [(await read())[0][0].id!] })
  await api.workoutAPI.update(first.id, corrected(first, 40))
  expect(weights(await read())[0][0]).toBe(40)
})

it('is not filled in again once taken away by hand, and nothing is asked', async () => {
  const { api } = await phone()
  const { program, day, read, log } = await planned(api)
  const first = await log([50, 8], null, null, null, null)
  const [row] = (await api.programAPI.get(program.id)).days![0].exercises!
  await api.programAPI.updateExercise(program.id, day.id!, row.id!, {
    sets: [{ id: row.sets![0].id, target_reps: 8, target_weight: 0 }, { id: row.sets![1].id, target_reps: 8, target_weight: 0 }],
  } as any)
  await api.workoutAPI.update(first.id, corrected(first, 52))
  expect(weights(await read())[0][0]).toBe(0)
  await log([55, 8], null, null, null, null)
  expect(weights(await read())[0][0]).toBe(0)
})

it('is written also where a suggestion without a weight was answered before, as a server does', async () => {
  const { api } = await phone()
  const { program, read, log } = await planned(api)
  await log([0, 12], null, null, null, null)
  await api.programAPI.resolveSuggestions(program.id, { accept: [], dismiss: [(await read())[0][0].id!] })
  await log([20, 8], null, null, null, null)
  expect(weights(await read())[0][0]).toBe(20)
})

it('leaves a typed weight that was taken away before anybody lifted it', async () => {
  const { api } = await phone()
  const { program, day, read, log } = await planned(api)
  const row = (await api.programAPI.get(program.id)).days![0].exercises![2]
  await api.programAPI.updateExercise(program.id, day.id!, row.id!, { sets: [{ id: row.sets![0].id, target_reps: 8, target_weight: 0 }] } as any)
  await log(null, null, null, [30, 8], null)
  expect(weights(await read())[2]).toEqual([0])
})
