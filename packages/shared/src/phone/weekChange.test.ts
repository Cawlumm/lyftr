import { addDays } from '../utils/dateUtils'
import roles from '../utils/starterPlans.json'
import type { Change } from '../pro/types'
import { agreed, dated, doneUnder, keptWeek, previewWeek, undone } from '../pro/week'
import { plannedNumber } from '../utils/trainingWeeks'
import { createPhone } from './client'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { syncServer } from './testing/syncServer'
import { tempDir } from './testing/temp'

// A changed week on real phones: kept, sent, restored, undone, and read after the plan was edited.
const temp = tempDir()
let made = 0
const TODAY = '2026-03-04' // a Wednesday
const clock = { at: 0 }
beforeEach(() => { clock.at = Date.parse('2026-03-04T05:06:07.000Z') })
const gear = { weight_unit: 'kg' as const }

const phoneAt = async (path = temp(`w${++made}.db`)) => {
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1', now: () => new Date(clock.at) })
  await phone.start()
  return { phone, api: phone.backend({ onHistoryChanged: () => {} }) }
}
type P = Awaited<ReturnType<typeof phoneAt>>
const visit = (p: P, server: ReturnType<typeof syncServer>) => { clock.at += 1000; return p.phone.sync.run('me', server.send) }

const lift = (exercise_id: number) => ({ exercise_id, sets: [1, 2, 3].map((n) => ({ set_number: n, target_reps: 8, target_weight: 50 })) })
const newPlan = (p: P) => p.api.programAPI.create({ name: 'Four', days: [[1], [4], [2, 5], [6, 7]].map((e, i) => ({ name: 'ABCD'[i], exercises: e.map(lift) })) } as any)

const planOf = async (p: P, name = 'Four') => (await p.api.programAPI.list()).find((x) => x.name === name)!
async function change(p: P, wish: object, programId?: number): Promise<Change[]> {
  const program = programId ? await p.api.programAPI.get(programId) : await planOf(p)
  const held = (await p.phone.weeks.changes()).programs[program.id] ?? []
  const preview = previewWeek({ program, wish, history: [], have: [], gear, today: TODAY, roles, perWeek: 4, held })
  clock.at += 1000
  return (await p.phone.weeks.saveChanges(program.id, agreed(held, preview, TODAY, new Date(clock.at).toISOString()))).programs[program.id]
}
const week = async (p: P, today = TODAY) => {
  const program = await planOf(p)
  return keptWeek(program, (await p.phone.weeks.changes()).programs[program.id], new Set(), gear, today)
}
const shape = (w: Awaited<ReturnType<typeof week>>) => w?.left.map((d) => [d.name, d.exercises.map((e) => e.exercise.name), d.exercises.map((e) => e.sets.length)])

it('reads back what was agreed to, by this phone’s numbers', async () => {
  const p = await phoneAt()
  const program = await newPlan(p)
  await change(p, { days: 2 })
  const kept = (await week(p))!
  expect(kept.left.map((d) => d.covers)).toEqual([[1, 2], [3, 4]].map((two) => two.map((n) => String(program.days![n - 1].id))))
  const own = new Set(program.days!.flatMap((d) => d.exercises!).flatMap((e) => e.sets).map((s) => s.id))
  expect(kept.left.flatMap((d) => d.exercises).flatMap((e) => e.sets).every((s) => own.has(s.id))).toBe(true)
  expect((await planOf(p)).days).toHaveLength(4)
})

it('is the same week on a second phone and after a new install, whatever numbers that phone gives', async () => {
  const [a, server] = [await phoneAt(), syncServer()]
  await newPlan(a)
  await change(a, { days: 2 })
  await visit(a, server)
  const b = await phoneAt()
  // Its own rows come first, so nothing has the number it has on the other.
  await b.api.programAPI.create({ name: 'Mine', days: [{ name: 'X', exercises: [lift(3)] }] } as any)
  await visit(b, server)
  await visit(b, server)
  expect(shape(await week(b))).toEqual(shape(await week(a)))
  expect((await planOf(b)).id).not.toBe((await planOf(a)).id)
  expect((await b.phone.weeks.changes()).counted).toEqual(['2026-03-02'])
})

it('keeps both when two phones change the week without a signal, and shows the later one', async () => {
  const [a, b, server] = [await phoneAt(), await phoneAt(), syncServer()]
  await newPlan(a)
  await visit(a, server); await visit(b, server)
  await change(a, { days: 2 })
  await change(b, { days: 1 })
  await visit(a, server); await visit(b, server); await visit(a, server)
  expect((await week(a))!.left).toHaveLength(1)
  expect(shape(await week(a))).toEqual(shape(await week(b)))
  // Undo gives the plan back on both, not the other phone's change.
  const id = (await planOf(a)).id
  await a.phone.weeks.saveChanges(id, undone((await a.phone.weeks.changes()).programs[id], TODAY))
  await visit(a, server); await visit(b, server)
  expect([await week(a), await week(b)]).toEqual([null, null])
})

it('comes back from a backup file', async () => {
  const a = await phoneAt()
  await newPlan(a)
  await change(a, { days: 2 })
  const text = await a.phone.backup.write()
  const b = await phoneAt()
  await b.phone.backup.load(await b.phone.backup.read(text))
  expect(shape(await week(b))).toEqual(shape(await week(a)))
})

it('counts the free weeks of a program that was deleted, and shows none of it', async () => {
  const p = await phoneAt()
  const { id } = await newPlan(p)
  await change(p, { days: 2 })
  await p.api.programAPI.delete(id)
  expect(await p.phone.weeks.changes()).toEqual({ programs: {}, counted: ['2026-03-02'] })
})

it('follows an edit of the plan: a removed day, a new exercise, a new name', async () => {
  const p = await phoneAt()
  const { id, days } = await newPlan(p)
  await change(p, { days: 2 })
  await p.api.programAPI.removeDay(id, days![1].id!)
  await p.api.programAPI.addExercises(id, days![0].id!, { exercises: [lift(3)] } as any)
  await p.api.programAPI.updateDay(id, days![0].id!, { name: 'New' })
  const [first] = shape(await week(p))!
  expect(first[0]).toBe('New')
  expect(first[1]).toEqual(expect.arrayContaining(['Barbell Bench Press', 'Sit-Up']))
  expect((await week(p))!.left.flatMap((d) => d.exercises).some((e) => e.exercise_id === 4)).toBe(false)
})

it('does not write again what is the same, and leaves alone what a newer app wrote', async () => {
  const p = await phoneAt()
  const { id } = await newPlan(p)
  await change(p, { days: 2 })
  const text = JSON.parse(await p.phone.backup.write())
  await p.phone.weeks.saveChanges(id, (await p.phone.weeks.changes()).programs[id])
  expect(JSON.parse(await p.phone.backup.write()).other_documents).toEqual(text.other_documents)

  const [doc] = text.other_documents
  text.other_documents = [{ ...doc, uid: 'odd', body: { ...doc.body, days: [{ what: 1 }] } }, { ...doc, uid: 'odder', body: {} }, doc]
  const b = await phoneAt()
  await b.phone.backup.load(await b.phone.backup.read(JSON.stringify(text)))
  expect((await b.phone.weeks.changes()).programs[(await planOf(b)).id]).toHaveLength(1)
})

it('asks a week agreed to with fewer days for no more than that, and only that week', async () => {
  const p = await phoneAt()
  await p.api.userAPI.updateSettings({ days_per_week: 4 })
  await newPlan(p)
  await change(p, { days: 2 })
  const numbers = async () => {
    const { numbers: held } = await p.phone.weeks.held()
    return ['2026-02-23', '2026-03-02', '2026-03-09'].map((w) => plannedNumber(held, w, 4))
  }
  expect(await numbers()).toEqual([4, 2, 4])
  const { id } = await planOf(p)
  await p.phone.weeks.saveChanges(id, undone((await p.phone.weeks.changes()).programs[id], TODAY))
  expect(await numbers()).toEqual([4, 4, 4])
})

it('keeps the weeks back in the order they come, and counts each with the workouts it asks for', async () => {
  const [a, server] = [await phoneAt(), syncServer()]
  await a.api.userAPI.updateSettings({ days_per_week: 4 })
  const { id, days } = await newPlan(a)
  const log = (on: string) => a.api.workoutAPI.create({
    name: 'W', started_at: `${on}T18:00:00.000Z`, tz_offset_minutes: 0, duration: 60, program_id: id, program_day_id: days![0].id,
    exercises: [{ exercise_id: 1, sets: [{ set_number: 1, reps: 8, weight: 50 }] }],
  } as any)
  await log(addDays(TODAY, -100))
  const history = (await a.api.workoutAPI.list({ limit: 10 })) as any[]
  const preview = previewWeek({ program: await planOf(a), wish: {}, history, have: [], gear, today: TODAY, roles, perWeek: 4 })
  clock.at += 1000
  await a.phone.weeks.saveChanges(id, agreed([], preview, TODAY, new Date(clock.at).toISOString()))
  await log(TODAY)
  await log(addDays(TODAY, 1))
  await visit(a, server)
  const b = await phoneAt()
  await visit(b, server)
  clock.at = Date.parse('2026-03-10T08:00:00.000Z')
  for (const p of [a, b]) {
    const program = await planOf(p)
    const kept = (await p.phone.weeks.changes()).programs[program.id]
    const weeks = dated(kept, [TODAY, addDays(TODAY, 1)], '2026-03-10', program)
    expect(keptWeek(program, weeks, new Set(), gear, '2026-03-10')!.change.back!.week).toBe(1)
    const { numbers } = await p.phone.weeks.held()
    expect(['2026-02-23', '2026-03-02', '2026-03-09', '2026-03-16'].map((w) => plannedNumber(numbers, w, 4))).toEqual([4, 3, 4, 4])
  }
})

describe('a workout that stands for several days', () => {
  const log = (p: P, day: number, covered: number[], on = TODAY) => planOf(p).then((program) => p.api.workoutAPI.create({
    name: 'W', started_at: `${on}T18:00:00.000Z`, tz_offset_minutes: 0, duration: 60, program_id: program.id, program_day_id: day, covered_day_ids: covered,
    exercises: [{ exercise_id: 1, sets: [{ set_number: 1, reps: 8, weight: 50 }] }],
  } as any))

  it('has done all of them, here, on another phone, and after a backup', async () => {
    const [a, server] = [await phoneAt(), syncServer()]
    const [d1, d2] = (await newPlan(a)).days!.map((d) => d.id!)
    await log(a, d2, [d1, d2, 999])
    const done = async (p: P) => {
      const program = await planOf(p)
      return [program.current_day_index, program.days!.filter((d) => program.done_day_ids!.includes(d.id!)).map((d) => d.name)]
    }
    expect(await done(a)).toEqual([2, ['A', 'B']])
    await visit(a, server)
    const b = await phoneAt()
    await b.api.programAPI.create({ name: 'Mine', days: [{ name: 'X', exercises: [] }] } as any)
    await visit(b, server)
    expect(await done(b)).toEqual([2, ['A', 'B']])
    const c = await phoneAt()
    await c.phone.backup.load(await c.phone.backup.read(await a.phone.backup.write()))
    expect(await done(c)).toEqual([2, ['A', 'B']])
    expect((await b.api.programAPI.rounds((await planOf(b)).id)).rounds[0].workouts[0].covered_day_ids).toHaveLength(2)
  })

  it('counts under the change, and the workout from that morning does not', async () => {
    const p = await phoneAt()
    const { id, days } = await newPlan(p)
    const [d1, d2] = days!.map((d) => d.id!)
    await log(p, d1, [])
    const held = await change(p, { days: 1 })
    const under = async () => doneUnder(held[held.length - 1], (await p.api.programAPI.rounds(id)).rounds.flatMap((r) => r.workouts))
    expect([...await under()]).toEqual([])
    await log(p, d2, [d2], addDays(TODAY, 1))
    expect([...await under()]).toEqual([d2])
  })
})
