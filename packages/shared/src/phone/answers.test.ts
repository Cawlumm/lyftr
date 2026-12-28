// The phone's answers for workouts, programs, weigh-ins and history, on real SQLite.
import bundled from '../../../../apps/app/assets/exercises.json'
import type { Backend } from '../backend'
import { i18n } from '../i18n'
import type { Exercise, Program, ProgramChange, Set as LoggedSet, Workout } from '../types'
import { instantToDay } from '../utils/dateUtils'
import bestsCases from './cases/bests.json'
import historyCases from './cases/exerciseHistory.json'
import lastCases from './cases/lastTimes.json'
import { difference } from './cases/runner'
import summaryCases from './cases/workoutSummaries.json'
import { createPhone } from './client'
import type { CatalogExercise } from './context'
import type { SqlSource } from './driver'
import { buildStarterPlan } from './starterPlan'
import { Store } from './store'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

const temp = tempDir()
const NOW = '2026-03-04T15:00:00.000Z'
const list = bundled.exercises as CatalogExercise[]
const id = (n: number) => `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`

async function started(exercises: readonly CatalogExercise[] = list, source: SqlSource = nodeSource(temp('a.db'))) {
  let now = Date.parse(NOW)
  const phone = createPhone({ source, catalogue: () => exercises, version: '1', now: () => new Date(now) })
  await phone.start()
  const changes: (number | undefined)[] = []
  const api: Backend = phone.backend({ onHistoryChanged: (w) => { changes.push(w) } })
  return { phone, api, changes, pass: (ms: number) => { now += ms } }
}

const refused = async (p: Promise<unknown>) => {
  const err = await p.then(() => { throw new Error('answered') }, (e) => e)
  return { status: err.response?.status, code: err.response?.data.code }
}

const bench = list.find((e) => e.slug === 'barbell-bench-press-medium-grip') ?? list.find((e) => e.equipment === 'barbell')!
const work = (weight: number, reps = 5, more: object = {}) => ({ weight, reps, ...more })
const workout = (name: string, at: string, sets: object[], more: object = {}) =>
  ({ name, started_at: at, duration: 1800, tz_offset_minutes: 0, exercises: [{ exercise_id: bench.n, rest_seconds: 90, sets }], ...more })

const answers = { goal: 'build_muscle' as const, experience: 'some' as const, days_per_week: 3, equipment: ['barbell', 'dumbbell', 'machine', 'cable'] }

describe('a week on a new phone', () => {
  it('holds together from the starter plan to a deleted workout', async () => {
    const { api, changes } = await started()
    const program = await api.programAPI.createStarter({ client_id: id(1), ...answers })
    expect(program.days.map((d) => d.exercises.length).every((n) => n >= 3)).toBe(true)
    expect(program).toMatchObject({ current_day_index: 0, done_day_ids: [] })
    expect(await api.programAPI.createStarter({ client_id: id(1), ...answers })).toEqual(program)
    expect(await api.programAPI.list()).toEqual([program])

    const day = program.days[0]
    const planned = (weight: number, at: string, client: number) => ({
      name: day.name!, started_at: at, duration: 2400, program_id: program.id, program_day_id: day.id, client_id: id(client),
      exercises: day.exercises.map((e) => ({
        exercise_id: e.exercise_id, rest_seconds: e.rest_seconds,
        sets: e.sets.map((s) => ({ weight, reps: Math.max(1, s.target_reps), program_set_id: s.id })),
      })),
    })

    const first = await api.workoutAPI.create(planned(50, '2026-02-25T15:00:00Z', 2))
    // The plan had no weights: these are written in, and nothing is left to ask.
    expect(first.progression).toBeUndefined()
    expect(first).not.toHaveProperty('program_id')
    expect(first.tz_offset_minutes).toBe(-300)
    expect(changes).toEqual([undefined])

    let now = await api.programAPI.get(program.id)
    expect(now).toMatchObject({ current_day_index: 1, done_day_ids: [day.id] })
    const set = now.days[0].exercises[0].sets[0]
    expect(set).toMatchObject({ target_weight: 50 })
    expect(set).not.toHaveProperty('suggested_weight')

    const second = await api.workoutAPI.create(planned(60, '2026-03-02T15:00:00Z', 3))
    // More than the plan's weight is asked about.
    expect(second.progression).toMatchObject({ program_id: program.id, is_pr: true })
    now = await api.programAPI.get(program.id)
    expect(now.days[0].exercises[0].sets[0]).toMatchObject({ target_weight: 50, suggested_weight: 60 })
    now = await api.programAPI.resolveSuggestions(program.id, { accept: [set.id!], dismiss: [] })
    expect(now.days[0].exercises[0].sets[0]).toMatchObject({ target_weight: 60 })
    expect(now.days[0].exercises[0].sets[0]).not.toHaveProperty('suggested_weight')
    expect((await api.programAPI.get(program.id)).current_day_index).toBe(1)

    // Sent again, nothing is written and nothing is staged.
    expect(await api.workoutAPI.create(planned(60, '2026-03-02T15:00:00Z', 3))).toEqual({ ...second, progression: undefined })
    expect(await api.workoutAPI.list()).toHaveLength(2)

    const summary = await api.workoutAPI.summary(second.id)
    expect(summary).toMatchObject({ day: '2026-03-02', program_id: program.id, program_day_id: day.id })
    expect(summary.bests[0]).toMatchObject({ weight: 60, set_id: second.exercises[0].sets[0].id })
    expect((await api.workoutAPI.summaries()).map((s) => s.id)).toEqual([second.id, first.id])
    expect((await api.workoutAPI.summaries({ from: '2026-02-01', to: '2026-02-28' })).map((s) => s.id)).toEqual([first.id])
    expect((await api.workoutAPI.summaries({ before_id: second.id, before: '2026-03-02' })).map((s) => s.id)).toEqual([first.id])

    const lift = day.exercises[0].exercise_id
    const bests = await api.statsAPI.bests('2026-03-04')
    expect(bests.exercises.find((e) => e.exercise_id === lift)).toMatchObject({ heaviest: 60 })
    expect((await api.exerciseAPI.lastSets()).exercises.find((e) => e.exercise_id === lift))
      .toMatchObject({ workout_id: second.id })
    expect((await api.exerciseAPI.getSummary(lift)).workouts).toBe(2)
    expect((await api.exerciseAPI.getProgress(lift)).points).toHaveLength(2)
    expect((await api.exerciseAPI.getWorkouts(lift, 0, 1)).map((w) => w.workout_id)).toEqual([second.id])
    expect((await api.exerciseAPI.list({ yours: true })).map((e) => e.id)).toContain(lift)
    expect((await api.programAPI.rounds(program.id)).rounds.flatMap((r) => r.workouts.map((w) => w.workout_id)))
      .toEqual([first.id, second.id])

    const yesterday = await api.weightAPI.log({ weight: 181, logged_at: '2026-03-03T12:00:00Z', client_id: id(4) })
    const today = await api.weightAPI.log({ weight: 180, logged_at: NOW, client_id: id(5) })
    expect(today).toMatchObject({ logged_on: instantToDay(NOW), user_id: 1 })
    expect((await api.weightAPI.list()).map((w) => w.id)).toEqual([today.id, yesterday.id])
    expect(await api.weightAPI.stats()).toMatchObject({ latest: 180, starting: 181, total_entries: 2, change_7d: -1 })

    await api.workoutAPI.delete(second.id)
    expect(changes[changes.length - 1]).toBe(second.id)
    expect((await api.workoutAPI.list()).map((w) => w.id)).toEqual([first.id])
    expect((await api.statsAPI.bests('2026-03-04')).exercises.find((e) => e.exercise_id === lift)).toMatchObject({ heaviest: 50 })
    expect((await api.exerciseAPI.getSummary(lift)).workouts).toBe(1)
    expect((await api.programAPI.get(program.id)).current_day_index).toBe(1)
    expect(await refused(api.workoutAPI.create(planned(60, '2026-03-02T15:00:00Z', 3)))).toEqual({ status: 410, code: 'WORKOUT_DELETED' })
    for (const call of [api.workoutAPI.get(second.id), api.workoutAPI.summary(second.id), api.workoutAPI.delete(second.id)]) {
      expect(await refused(call)).toEqual({ status: 404, code: 'WORKOUT_NOT_FOUND' })
    }
  })

  it('builds the plan the rule builds', async () => {
    const { api } = await started()
    const made = await api.programAPI.createStarter({ client_id: id(1), ...answers })
    const plan = buildStarterPlan(answers, list.map((e) => ({ ...e, id: e.n, tracking_type: e.tracking_type as never })))!
    expect(made.days.map((d) => ({
      name: d.name,
      exercises: d.exercises.map((e) => ({
        exercise_id: e.exercise_id, rest_seconds: e.rest_seconds, sets: e.sets.map(({ id: _, ...s }) => s),
      })),
    }))).toEqual(plan.days)
    expect(made.name).toBe(plan.name)
  })

  it('builds a new plan for the id of a deleted one, as the server does', async () => {
    const { api } = await started()
    const first = await api.programAPI.createStarter({ client_id: id(1), ...answers })
    await api.programAPI.delete(first.id)
    const next = await api.programAPI.createStarter({ client_id: id(1), ...answers })
    expect(next.id).not.toBe(first.id)
    expect(await api.programAPI.createStarter({ client_id: id(1), ...answers })).toEqual(next)
  })

  it('refuses a starter plan as the server does', async () => {
    const { api } = await started()
    const make = (more: object) => refused(api.programAPI.createStarter({ client_id: id(1), ...answers, ...more }))
    expect(await make({ client_id: 'x' })).toEqual({ status: 422, code: 'INVALID_CLIENT_ID' })
    expect(await make({ equipment: ['sofa'] })).toEqual({ status: 422, code: 'INVALID_TAXONOMY' })
    for (const bad of [{ days_per_week: 9 }, { days_per_week: 1 }, { goal: 'fly' }, { experience: 'x' }, { client_id: '' }]) {
      expect(await make(bad)).toEqual({ status: 422, code: 'VALIDATION_FAILED' })
    }
    const thin = await started([])
    expect(await refused(thin.api.programAPI.createStarter({ client_id: id(1), ...answers })))
      .toEqual({ status: 422, code: 'STARTER_UNAVAILABLE' })
  })
})

describe('the answers the rule cases give, asked of the store', () => {
  interface CaseInput { workouts?: Workout[]; exercise?: Exercise; date?: string; locale?: string }

  // Saves a case's workouts through the phone, and says which numbers they were given.
  async function loaded(input: CaseInput) {
    const exercises = new Map<number, Exercise>()
    for (const w of input.workouts!) for (const b of w.exercises) exercises.set(b.exercise_id, b.exercise)
    const { api } = await started([...exercises.values()].map((e): CatalogExercise => ({
      n: e.id, id: id(e.id), slug: '', name: e.name, name_es: e.name, muscle_group: 'chest', secondary_muscles: [],
      equipment: e.equipment, category: 'strength', tracking_type: e.tracking_type || 'weight_reps',
    })))
    const workouts = new Map<number, number>()
    const sets = new Map<number, number>()
    const inOrder = <T>(rows: T[] | undefined, by: (r: T) => number) => [...(rows ?? [])].sort((a, b) => by(a) - by(b))
    for (const w of inOrder(input.workouts, (x) => x.id)) {
      const blocks = inOrder(w.exercises, (b) => b.order_index ?? 0)
      const saved = await api.workoutAPI.create({
        ...w, tz_offset_minutes: w.tz_offset_minutes ?? 0,
        // Some cases label rows apart as one superset, which no save accepts and no rule here reads.
        exercises: blocks.map((b) => ({ ...b, superset_group: null, sets: inOrder<LoggedSet>(b.sets, (s) => s.set_number) })),
      })
      workouts.set(w.id, saved.id)
      blocks.forEach((b, i) => inOrder<LoggedSet>(b.sets, (s) => s.set_number)
        .forEach((s, j) => sets.set(s.id!, saved.exercises[i].sets[j].id!)))
    }
    return { api, workouts, sets }
  }

  // A case's answer with the numbers the phone gave in place of the case's own.
  const renumbered = (value: any, maps: { workouts: Map<number, number>; sets: Map<number, number> }, key = ''): any => {
    if (Array.isArray(value)) return value.map((v) => renumbered(v, maps, key))
    if (value === null || typeof value !== 'object') {
      if (key === 'workout_id' || key === 'record_workout_ids') return maps.workouts.get(value) ?? value
      return key === 'set_id' ? maps.sets.get(value) ?? value : value
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renumbered(v, maps, k)]))
  }

  // The phone always stores an offset, where a case's workout without one reads as UTC.
  const offsets = (value: unknown) => JSON.parse(JSON.stringify(value, (k, v) => (k === 'tz_offset_minutes' && v === 0 ? undefined : v)))

  const named = <T extends { name: string; input: unknown }>(cases: T[]) =>
    cases.filter((c) => (c.input as CaseInput).workouts && !(c.input as CaseInput).locale).map((c) => [c.name, c] as const)

  it.each(named(lastCases.cases))('last time: %s', async (_name, c) => {
    const { api, ...maps } = await loaded(c.input as never)
    expect(difference(offsets(await api.exerciseAPI.lastSets()), offsets({ user_id: 1, exercises: renumbered(c.answer, maps).exercises }))).toBeNull()
  })

  it.each(named(bestsCases.cases.filter((c) => c.name !== 'translated and own names')))('bests: %s', async (_name, c) => {
    const { api } = await loaded(c.input as never)
    expect(difference(await api.statsAPI.bests((c.input as CaseInput).date), c.answer)).toBeNull()
  })

  it.each(named(summaryCases.cases).slice(0, 3))('summaries: %s', async (_name, c) => {
    const { api, ...maps } = await loaded(c.input as never)
    const want = (c.answer as any[])[0]
    const got = await api.workoutAPI.summaries()
    // Programs of the case are not on this phone, so no day is kept.
    const strip = ({ program_id: _p, program_day_id: _d, ...s }: any) => s
    const mapped = (want as any[]).map((s) => strip({ ...renumbered(s, maps), id: maps.workouts.get(s.id) }))
    expect(difference(got.map(strip), mapped)).toBeNull()
  })

  it.each(named(historyCases.cases))('exercise page: %s', async (_name, c) => {
    const input = c.input as unknown as CaseInput & { queries: { op: string; today: string; days?: number; offset?: number; limit?: number }[] }
    const { api, ...maps } = await loaded(input)
    for (const [i, q] of input.queries.entries()) {
      // The summary and the line count back from the phone's own today.
      if (q.op !== 'workouts') continue
      const got = await api.exerciseAPI.getWorkouts(input.exercise!.id, q.offset!, q.limit!)
      expect(difference(offsets(got), offsets(renumbered((c.answer as any[])[i], maps)))).toBeNull()
    }
  })
})

describe('workouts', () => {
  it('changes one part at a time', async () => {
    const { api, changes } = await started()
    const made = await api.workoutAPI.create(workout('Push', '2026-03-01T10:00:00Z', [work(100), work(105)]))
    const block = made.exercises[0]
    const info = await api.workoutAPI.updateInfo(made.id, { name: '  Pull  ', duration: 60, started_at: '2026-02-28T10:00:00Z' })
    expect(info).toMatchObject({ name: 'Pull', duration: 60, started_at: '2026-02-28T10:00:00Z', tz_offset_minutes: -300 })
    expect(info).not.toHaveProperty('exercises')

    const added = await api.workoutAPI.addSet(made.id, block.id!, { weight: 95, reps: 8, set_number: 1, client_id: id(1) })
    expect(added.sets.map((s) => [s.set_number, s.weight])).toEqual([[1, 95], [2, 100], [3, 105]])
    expect(await api.workoutAPI.addSet(made.id, block.id!, { weight: 1, client_id: id(1) })).toEqual(added)
    const changed = await api.workoutAPI.updateSet(made.id, added.sets[1].id!, { reps: 6 })
    expect(changed.sets[1]).toMatchObject({ weight: 100, reps: 6 })
    const after = await api.workoutAPI.removeSet(made.id, added.sets[0].id!)
    expect(after.sets.map((s) => s.set_number)).toEqual([1, 2])
    // Gone stays gone, to the removal asked again and to a late retry of the add.
    expect(await api.workoutAPI.removeSet(made.id, added.sets[0].id!)).toEqual({ workout_id: made.id, workout_exercise_id: 0, sets: [] })
    expect((await api.workoutAPI.addSet(made.id, block.id!, { weight: 95, client_id: id(1) })).sets).toHaveLength(2)
    expect((await api.workoutAPI.get(made.id)).exercises[0].sets).toEqual(after.sets)
    expect(changes.slice(1).every((c) => c === made.id)).toBe(true)

    await api.workoutAPI.addSet(made.id, block.id!, { weight: 90, client_id: id(2) })
    const replaced = await api.workoutAPI.update(made.id, { name: 'Legs', exercises: [{ exercise_id: bench.n, sets: [work(50)] }] })
    expect(replaced).toMatchObject({ name: 'Legs', duration: 0, started_at: '2026-02-28T10:00:00Z', tz_offset_minutes: -300 })
    expect(replaced.exercises[0].id).not.toBe(block.id)
    expect((await api.workoutAPI.addSet(made.id, replaced.exercises[0].id!, { weight: 90, client_id: id(2) })).sets).toHaveLength(1)
  })

  it('refuses as the server does', async () => {
    const { api, changes } = await started()
    const made = await api.workoutAPI.create(workout('Push', '2026-03-01T10:00:00Z', [work(100)]))
    const block = made.exercises[0].id!
    const before = changes.length
    expect(await refused(api.workoutAPI.create({ name: '' }))).toEqual({ status: 422, code: 'VALIDATION_FAILED' })
    for (const started_at of ['soon', '', '2026-01-02', '2026-01-02T10:00:00', '2026-02-30T10:00:00Z']) {
      expect(await refused(api.workoutAPI.create({ name: 'x', started_at }))).toEqual({ status: 400, code: 'BODY_UNREADABLE' })
    }
    for (const bad of [{ reps: 2.5 }, { weight: '5' }]) {
      expect(await refused(api.workoutAPI.create(workout('x', NOW, [bad])))).toEqual({ status: 400, code: 'NOT_A_NUMBER' })
    }
    expect(await refused(api.weightAPI.log({ weight: 180, logged_at: '2026-01-02' }))).toEqual({ status: 400, code: 'BODY_UNREADABLE' })
    expect(await refused(api.workoutAPI.create({ name: 'x', exercises: [{ exercise_id: 999999 }] }))).toEqual({ status: 400, code: 'UNKNOWN_EXERCISES' })
    expect(await refused(api.workoutAPI.create({ name: 'x', client_id: 'x' }))).toEqual({ status: 422, code: 'INVALID_CLIENT_ID' })
    expect(await refused(api.workoutAPI.update(1, workout('x', NOW, [])))).toEqual({ status: 404, code: 'WORKOUT_NOT_FOUND' })
    expect(await refused(api.workoutAPI.updateInfo(made.id, { name: ' ' }))).toMatchObject({ code: 'REQUIRED' })
    expect(await refused(api.workoutAPI.updateInfo(1, { name: 'a' }))).toEqual({ status: 404, code: 'WORKOUT_NOT_FOUND' })
    expect(await refused(api.workoutAPI.addSet(made.id, 1, {}))).toEqual({ status: 404, code: 'ENTRY_NOT_FOUND' })
    expect(await refused(api.workoutAPI.addSet(1, block, {}))).toEqual({ status: 404, code: 'WORKOUT_NOT_FOUND' })
    expect(await refused(api.workoutAPI.updateSet(made.id, 1, {}))).toEqual({ status: 404, code: 'ENTRY_NOT_FOUND' })
    expect(await refused(api.workoutAPI.updateSet(made.id, 1, { reps: -1 }))).toEqual({ status: 422, code: 'VALIDATION_FAILED' })
    expect(await refused(api.workoutAPI.summaries({ from: '1 March' }))).toEqual({ status: 400, code: 'INVALID_FROM_DATE' })
    expect(await refused(api.statsAPI.bests('x'))).toEqual({ status: 400, code: 'INVALID_DATE' })
    expect(changes).toHaveLength(before)
    expect(await api.workoutAPI.get(made.id)).toEqual(made)
  })

  it('pages and searches as the server does', async () => {
    const { api } = await started()
    for (let i = 1; i <= 23; i++) await api.workoutAPI.create(workout(i % 2 ? 'Push' : 'Pull', `2026-02-${String(i).padStart(2, '0')}T10:00:00Z`, []))
    expect(await api.workoutAPI.list()).toHaveLength(20)
    expect(await api.workoutAPI.list({ limit: 100 })).toHaveLength(23)
    // More than a page holds is a page of the usual length.
    expect(await api.workoutAPI.list({ limit: 1000 })).toHaveLength(20)
    expect((await api.workoutAPI.list({ q: 'pus', limit: 2 })).map((w) => w.started_at.slice(8, 10))).toEqual(['23', '21'])
    expect(await api.workoutAPI.list({ offset: 20 })).toHaveLength(3)
  })

  it('hands out lists of its own, and reads in the language of the moment', async () => {
    const { api } = await started()
    const made = await api.workoutAPI.create(workout('a', NOW, [work(100)]))
    const muscles = made.exercises[0].exercise.secondary_muscles
    const want = [...muscles]
    muscles.push('changed by a screen')
    expect((await api.workoutAPI.get(made.id)).exercises[0].exercise.secondary_muscles).toEqual(want)
    expect((await api.statsAPI.bests()).exercises[0].name).toBe(bench.name)
    await i18n.changeLanguage('es')
    try {
      expect((await api.statsAPI.bests()).exercises[0].name).toBe(bench.name_es)
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('reads an own exercise as it is now, however it was renamed or archived', async () => {
    const { api } = await started()
    const own = await api.exerciseAPI.create({ name: 'Wall Sit', muscle_group: 'quadriceps', tracking_type: 'weight_reps' })
    const made = await api.workoutAPI.create({ name: 'a', exercises: [{ exercise_id: own.id, sets: [work(10)] }] })
    const program = await api.programAPI.create({ name: 'p', days: [{ name: 'd', exercises: [{ exercise_id: own.id, sets: [{}] }] }] })
    await api.workoutAPI.list()
    expect((await api.statsAPI.bests()).exercises[0].name).toBe('Wall Sit')
    await api.exerciseAPI.update(own.id, { name: 'Chair', muscle_group: 'quadriceps' })
    await api.exerciseAPI.archive(own.id)
    const now = { name: 'Chair', archived: true }
    expect((await api.workoutAPI.get(made.id)).exercises[0].exercise).toMatchObject(now)
    expect((await api.workoutAPI.list())[0].exercises[0].exercise).toMatchObject(now)
    expect((await api.programAPI.get(program.id)).days[0].exercises[0].exercise).toMatchObject(now)
    expect((await api.statsAPI.bests()).exercises[0].name).toBe('Chair')
  })
})

describe('weigh-ins', () => {
  it('keeps one a day, and what was replaced or deleted stays gone', async () => {
    const { api } = await started()
    const first = await api.weightAPI.log({ weight: 180, notes: 'am', logged_at: NOW, client_id: id(1) })
    expect(await api.weightAPI.log({ weight: 999, client_id: id(1) })).toEqual(first)
    const over = await api.weightAPI.log({ weight: 182, logged_at: NOW, client_id: id(2) })
    expect(over).toMatchObject({ id: first.id, weight: 182, client_id: id(2), created_at: first.created_at })
    expect(over).not.toHaveProperty('notes')
    expect(await refused(api.weightAPI.log({ weight: 180, client_id: id(1) }))).toEqual({ status: 410, code: 'ENTRY_DELETED' })

    const older = await api.weightAPI.log({ weight: 170, logged_on: '2026-03-01', client_id: id(3) })
    const moved = await api.weightAPI.update(older.id, { weight: 171, logged_at: NOW })
    expect((await api.weightAPI.list()).map((w) => w.id)).toEqual([moved.id])
    expect(await api.weightAPI.get(moved.id)).toEqual(moved)
    await api.weightAPI.delete(moved.id)
    expect(await api.weightAPI.list()).toEqual([])
    for (const n of [2, 3]) {
      expect(await refused(api.weightAPI.log({ weight: 180, client_id: id(n) }))).toEqual({ status: 410, code: 'ENTRY_DELETED' })
    }
    for (const call of [api.weightAPI.get(moved.id), api.weightAPI.delete(moved.id), api.weightAPI.update(moved.id, { weight: 1 })]) {
      expect(await refused(call)).toEqual({ status: 404, code: 'ENTRY_NOT_FOUND' })
    }
    expect(await refused(api.weightAPI.log({ weight: 0 }))).toEqual({ status: 422, code: 'VALIDATION_FAILED' })
    expect(await refused(api.weightAPI.list({ to: 'x' }))).toEqual({ status: 400, code: 'INVALID_TO_DATE' })
  })
})

describe('refusals of a part of a program', () => {
  it('judges the body before the program, and says which rule it broke', async () => {
    const { api } = await started()
    const params = async (call: Promise<unknown>) => (await call.then(() => null, (e) => e)).response.data
    for (const call of [
      api.programAPI.addDay(1, { position: -1 }),
      api.programAPI.orderDays(1, Array.from({ length: 501 }, (_, i) => i)),
      api.programAPI.addExercises(1, 1, { exercises: [{ exercise_id: bench.n, rest_seconds: -1 }] }),
      api.programAPI.updateExercise(1, 1, 1, { rest_seconds: 86401 }),
      api.programAPI.orderExercises(1, 1, [{ id: 1, superset_group: 1000 }]),
      api.workoutAPI.create({ name: '' }),
    ]) {
      const data = await params(call)
      expect(data).toMatchObject({ code: 'VALIDATION_FAILED' })
      expect(data.params.violations.length).toBeGreaterThan(0)
    }
    expect(await params(api.programAPI.addDay(1, { client_id: 'x' }))).toMatchObject({ code: 'INVALID_CLIENT_ID' })
    expect(await params(api.programAPI.addDay(1, {}))).toMatchObject({ code: 'PROGRAM_NOT_FOUND' })
  })
})

describe('programs', () => {
  const lifts = list.filter((e) => e.equipment === 'barbell' && e.tracking_type === 'weight_reps').slice(0, 4).map((e) => e.n)
  const request = {
    name: 'Mine',
    days: [
      { name: 'A', exercises: [{ exercise_id: lifts[0], sets: [{ target_reps: 5 }] }, { exercise_id: lifts[1], sets: [{}] }] },
      { name: 'Rest', is_rest_day: true },
      { name: 'B', exercises: [{ exercise_id: lifts[2], sets: [{}] }] },
    ],
  }

  // The page's copy after an answer: changed days by id, in the order of day_ids.
  const merged = (before: Program, change: ProgramChange): Program => ({
    ...before,
    name: change.name,
    notes: change.notes,
    current_day_index: change.current_day_index,
    done_day_ids: change.done_day_ids,
    days: change.day_ids.map((dayId, i) => ({ ...(change.days.find((d) => d.id === dayId) ?? before.days.find((d) => d.id === dayId)!), order_index: i })),
  })

  it('stores what each of the one-part changes answers', async () => {
    const { api } = await started()
    let page = await api.programAPI.create(request)
    const step = async (change: Promise<ProgramChange>) => {
      page = merged(page, await change)
      expect(await api.programAPI.get(page.id)).toEqual(page)
    }
    const api_ = api.programAPI
    const [a, rest, b] = page.days.map((d) => d.id!)
    await step(api_.updateInfo(page.id, { name: ' Ours ', notes: 'n' }))
    await step(api_.orderDays(page.id, [b, a, rest]))
    await step(api_.addDay(page.id, { client_id: id(1), name: 'C', copy_of: a }))
    await step(api_.addDay(page.id, { client_id: id(1), name: 'C', copy_of: a }))
    expect(page.days).toHaveLength(4)
    const c = page.days[3].id!
    await step(api_.updateDay(page.id, rest, { is_rest_day: false, name: 'D' }))
    await step(api_.removeDay(page.id, c))
    await step(api_.restoreDay(page.id, c))
    await step(api_.addExercises(page.id, b, { exercises: [{ client_id: id(2), exercise_id: lifts[3], sets: [{ target_reps: 8 }] }] }))
    const rows = () => page.days.find((d) => d.id === b)!.exercises
    const [first, added] = rows().map((r) => r.id!)
    await step(api_.updateExercise(page.id, b, added, { notes: 'slow', rest_seconds: 45 }))
    await step(api_.orderExercises(page.id, b, [{ id: added, superset_group: 1 }, { id: first, superset_group: 1 }]))
    await step(api_.removeExercise(page.id, b, added))
    await step(api_.restoreExercise(page.id, b, added))
    expect(rows().map((r) => [r.id, r.superset_group])).toEqual([[added, 1], [first, 1]])
    expect((await api.programAPI.list())[0]).toEqual(page)
  })

  it('unlinks its workouts when deleted, and no retried add brings a gone row back', async () => {
    const { api, pass } = await started()
    const one = await api.programAPI.create(request)
    const two = await api.programAPI.create({ ...request, name: 'Other' })
    const day = one.days[0]
    await api.programAPI.addExercises(one.id, day.id!, { exercises: [{ client_id: id(3), exercise_id: lifts[3] }] })
    const row = (await api.programAPI.get(one.id)).days[0].exercises[2]
    await api.programAPI.removeExercise(one.id, day.id!, row.id!)
    const saved = await api.workoutAPI.create(workout('w', NOW, [], { program_id: one.id, program_day_id: day.id }))
    expect((await api.workoutAPI.summary(saved.id)).program_day_id).toBe(day.id)
    // Past 30 days the next change clears the row for good.
    pass(31 * 86_400_000)
    await api.programAPI.updateInfo(one.id, {})
    await api.programAPI.delete(one.id)
    expect(await api.workoutAPI.summary(saved.id)).toMatchObject({ program_id: one.id })
    expect(await api.workoutAPI.summary(saved.id)).not.toHaveProperty('program_day_id')
    const again = await api.programAPI.addExercises(two.id, two.days[0].id!, { exercises: [{ client_id: id(3), exercise_id: lifts[3] }] })
    expect(again.days[0].exercises).toHaveLength(2)
    for (const call of [api.programAPI.get(one.id), api.programAPI.delete(one.id), api.programAPI.rounds(one.id),
      api.programAPI.update(one.id, request), api.programAPI.updateInfo(one.id, {}), api.programAPI.resolveSuggestions(one.id, { accept: [], dismiss: [] })]) {
      expect(await refused(call)).toEqual({ status: 404, code: 'PROGRAM_NOT_FOUND' })
    }
  })

  it('saves whole, keeping the days their workouts name', async () => {
    const { api } = await started()
    const made = await api.programAPI.create(request)
    const saved = await api.workoutAPI.create(workout('w', NOW, [], { program_id: made.id, program_day_id: made.days[0].id }))
    const next = await api.programAPI.update(made.id, { name: 'New', day_ids_known: true, days: [{ ...request.days[2], id: made.days[2].id }] })
    expect(next.days.map((d) => d.id)).toEqual([made.days[2].id])
    expect(await api.workoutAPI.summary(saved.id)).not.toHaveProperty('program_day_id')
    expect(await refused(api.programAPI.create({ name: '', days: [] }))).toEqual({ status: 422, code: 'VALIDATION_FAILED' })
    expect(await refused(api.programAPI.create({ name: 'x', days: [{ exercises: [{ exercise_id: 999999 }] }] })))
      .toEqual({ status: 400, code: 'UNKNOWN_EXERCISES' })
    expect(await refused(api.programAPI.addExercises(made.id, made.days[2].id!, { exercises: [{ exercise_id: 999999 }] })))
      .toEqual({ status: 400, code: 'UNKNOWN_EXERCISES' })
  })
})

describe('the workouts kept in memory', () => {
  // A source whose writes of one kind fail, and which counts the reads of all workouts.
  function watched(path: string) {
    const inner = nodeSource(path)
    const state = { fail: '', reads: 0 }
    const source: SqlSource = {
      ...inner,
      open: async () => {
        const db = await inner.open()
        return {
          ...db,
          run: async (sql, params) => {
            if (state.fail && sql.startsWith('INSERT INTO docs') && params?.[2] === state.fail) throw new Error('disk full')
            if (state.fail === 'workout' && sql.startsWith('UPDATE docs SET body = ? WHERE')) throw new Error('disk full')
            return db.run(sql, params)
          },
          all: <T>(sql: string, params?: (string | number | null)[]) => {
            if (params?.[0] === 'workout') state.reads++
            return db.all<T>(sql, params)
          },
        }
      },
    }
    return { source, state }
  }

  it('reads them once, and again after a write', async () => {
    const { source, state } = watched(temp('a.db'))
    const { api } = await started(list, source)
    await api.workoutAPI.list()
    await api.workoutAPI.summaries()
    await api.statsAPI.bests()
    await api.programAPI.list()
    await api.weightAPI.log({ weight: 180 })
    await api.exerciseAPI.lastSets()
    expect(state.reads).toBe(1)
    const made = await api.workoutAPI.create(workout('a', NOW, [work(100)]))
    expect((await api.workoutAPI.list()).map((w) => w.id)).toEqual([made.id])
    expect(state.reads).toBe(2)
  })

  it('a read in line before an erase does not bring the erased workouts back', async () => {
    const { phone, api } = await started()
    await api.workoutAPI.create(workout('a', NOW, [work(100)]))
    // In the same turn: the read is in line when the erase is asked for.
    await Promise.all([api.workoutAPI.list(), phone.erase(), phone.start()])
    expect(await api.workoutAPI.list()).toEqual([])
    expect(await api.workoutAPI.summaries()).toEqual([])
    expect((await api.statsAPI.bests()).exercises).toEqual([])
  })

  it('a write that fails half way leaves nothing behind, in the file or in memory', async () => {
    const path = temp('a.db')
    const { source, state } = watched(path)
    const { api, changes } = await started(list, source)
    const program = await api.programAPI.createStarter({ client_id: id(1), ...answers })
    const day = program.days[0]
    const sets = day.exercises[0].sets.map((s) => ({ weight: 50, reps: 10, program_set_id: s.id }))
    const request = {
      name: 'w', program_id: program.id, program_day_id: day.id,
      exercises: [{ exercise_id: day.exercises[0].exercise_id, sets }],
    }
    await api.workoutAPI.list()
    state.fail = 'workout'
    expect(await refused(api.workoutAPI.create(request))).toEqual({ status: 500, code: 'INTERNAL_ERROR' })
    state.fail = ''
    expect(await api.programAPI.get(program.id)).toEqual(program)
    expect(await api.workoutAPI.list()).toEqual([])
    expect(changes).toEqual([])

    // A program's change links its workouts after itself.
    const made = await api.workoutAPI.create(request)
    const before = await api.programAPI.get(program.id)
    state.fail = 'workout'
    expect(await refused(api.programAPI.delete(program.id))).toMatchObject({ status: 500 })
    state.fail = ''
    expect(await api.programAPI.get(program.id)).toEqual(before)
    expect((await api.workoutAPI.summary(made.id)).program_day_id).toBe(day.id)
  })
})

describe('a thousand workouts', () => {
  it('is quick enough to start, to show Home and to save one more', async () => {
    const path = temp('a.db')
    const lifts = list.filter((e) => e.equipment === 'barbell').slice(0, 30)
    const first = await started(list, nodeSource(path))
    const program = await first.api.programAPI.createStarter({ client_id: id(1), ...answers })
    let n = 1
    await new Store(nodeSource(path)).write(async (tx) => {
      for (let i = 0; i < 1000; i++) {
        const at = new Date(Date.parse(NOW) - (1000 - i) * 86_400_000).toISOString()
        await tx.put({
          kind: 'workout', day: at.slice(0, 10), at,
          body: {
            name: 'Day', notes: '', duration: 3600, started_at: at, tz_offset_minutes: 0, created_at: at,
            exercises: Array.from({ length: 5 }, (_, b) => ({
              id: n++, uid: id(n), exercise: lifts[(i + b) % lifts.length].id, order_index: b, notes: '', rest_seconds: 90,
              superset_group: null,
              sets: Array.from({ length: 4 }, (_, s) => ({
                id: n++, uid: id(n), set_number: s + 1, reps: 8, weight: 100 + (i % 50), duration: 0, distance: 0, rpe: 0, is_warmup: s === 0,
              })),
            })),
          },
        })
      }
    })

    const ms: Record<string, number> = {}
    const time = async <T>(name: string, task: () => Promise<T>) => {
      const at = performance.now()
      const out = await task()
      ms[name] = Math.round(performance.now() - at)
      return out
    }
    const phone = createPhone({ source: nodeSource(path), catalogue: () => list, version: '1', now: () => new Date(NOW) })
    const api = phone.backend({ onHistoryChanged: () => {} })
    await time('start, reading all', async () => { await phone.start(); await api.workoutAPI.list({ limit: 1 }) })
    const [home] = await time('Home: 84 newest, summaries, bests, programs', () => Promise.all([
      api.workoutAPI.list({ limit: 84 }), api.workoutAPI.summaries(), api.statsAPI.bests(), api.programAPI.list(),
    ]))
    expect(home).toHaveLength(84)
    await time('- list 84', () => api.workoutAPI.list({ limit: 84 }))
    await time('- summaries', () => api.workoutAPI.summaries())
    await time('- bests', () => api.statsAPI.bests())
    await time('- programs', () => api.programAPI.list())
    await time('one create from a program', () => api.workoutAPI.create(workout('new', NOW, [work(200)], {
      program_id: program.id, program_day_id: program.days[0].id,
    })))
    await time('the list after it (read all again)', () => api.workoutAPI.list({ limit: 84 }))
    console.log('1,000 workouts, ms on this machine:', JSON.stringify(ms))
    expect(Object.values(ms).every((v) => v < 5000)).toBe(true)
  }, 60_000)
})
