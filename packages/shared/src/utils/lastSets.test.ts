import { i18n } from '../i18n'
import type { ActiveSessionExercise, LastTime, LastSet } from '../types'
import { blankSessionSet, createWorkoutSession } from '../stores/workoutSession'
import { createMemoryStorage } from '../testing/memoryStorage'
import { fillFromLast, lastSetFor, lastTimesOfPayload, lastTimeWords, mergeLastTimes, planTarget, savesUnseenFigure, shownTarget } from './lastSets'

const set = (p: Partial<LastSet>): LastSet => ({ reps: 0, weight: 0, duration: 0, distance: 0, ...p })
const time = (sets: LastSet[], started_at = '2026-03-01T10:00:00Z', exercise_id = 1): LastTime => ({ exercise_id, started_at, sets })
const bench = [set({ weight: 185, reps: 8 }), set({ weight: 190, reps: 6 })]

const exercise = (type: string, ...sets: Partial<ReturnType<typeof blankSessionSet>>[]): ActiveSessionExercise => ({
  exercise_id: 1,
  exercise: { id: 1, name: 'X', tracking_type: type } as never,
  notes: '',
  sets: sets.map((s, i) => ({ ...blankSessionSet(i + 1), ...s })),
})
const filled = (ex: ActiveSessionExercise, sets: LastSet[]) => fillFromLast([ex], { 1: time(sets) })[0].sets

describe('fillFromLast', () => {
  it('starts blank sets from the same position, and extra ones from the last', () => {
    const out = filled(exercise('weight_reps', {}, {}, {}), bench)
    expect(out.map((s) => [s.actual_weight, s.actual_reps])).toEqual([[185, 8], [190, 6], [190, 6]])
  })

  it('lets a target win, field by field', () => {
    const [s] = filled(exercise('weight_reps', { target_reps: 10, actual_reps: 10 }), bench)
    expect([s.actual_weight, s.actual_reps]).toEqual([185, 10])
    const [t] = filled(exercise('weight_reps', { target_weight: 100, actual_weight: 100 }), bench)
    expect([t.actual_weight, t.actual_reps]).toEqual([100, 8])
  })

  it('leaves a touched set alone', () => {
    const touched = [{ completed: true }, { actual_reps: 3 }, { actual_weight: 50 }, { duration: 9 }, { timer_started_at: 1 }]
    const ex = exercise('weight_reps', ...touched)
    expect(filled(ex, bench)).toEqual(ex.sets)
  })

  it('does not count a warm-up as a position, and fills none', () => {
    const out = filled(exercise('weight_reps', { is_warmup: true }, {}), bench)
    expect(out.map((s) => s.actual_weight)).toEqual([0, 185])
  })

  it('fills only what the tracking type asks for', () => {
    const held = [set({ weight: 20, reps: 5, duration: 40, distance: 1000 })]
    const [reps] = filled(exercise('reps', {}), held)
    expect([reps.actual_reps, reps.actual_weight, reps.target_duration]).toEqual([5, 0, undefined])
    const [carry] = filled(exercise('time_weight', {}), held)
    expect([carry.actual_weight, carry.actual_reps, carry.target_duration, carry.target_distance]).toEqual([20, 0, 40, undefined])
  })

  it('makes time and distance a marked target, never a logged value', () => {
    const [run] = filled(exercise('distance_time', {}), [set({ duration: 600, distance: 2000 })])
    expect(run).toMatchObject({ target_duration: 600, target_distance: 2000, target_from_last: true })
    expect([run.duration, run.distance]).toEqual([undefined, undefined])
    expect(planTarget(run).target_duration).toBeUndefined()
    const [planned] = filled(exercise('distance_time', { target_distance: 5000 }), [set({ duration: 600, distance: 2000 })])
    expect([planned.target_distance, planned.target_duration]).toEqual([5000, undefined])
    expect(planTarget(planned)).toBe(planned)
  })
})

describe('lastTimesOfPayload and merge', () => {
  const payload = {
    started_at: '2026-03-02T10:00:00Z', tz_offset_minutes: 60,
    exercises: [
      { exercise_id: 1, sets: [{ reps: 10, weight: 45, is_warmup: true }, { reps: 8, weight: 135 }] },
      { exercise_id: 1, sets: [{ reps: 6, weight: 140 }] },
      { exercise_id: 2, sets: [{ reps: 10, is_warmup: true }] },
    ],
  }

  it('reads working sets only, both blocks together', () => {
    const out = lastTimesOfPayload(payload)
    expect(out).toHaveLength(1)
    expect(out[0].sets.map((s) => s.weight)).toEqual([135, 140])
  })

  it('keeps the newest workout whatever the order', () => {
    const held = mergeLastTimes({}, lastTimesOfPayload(payload))
    expect(mergeLastTimes(held, [time(bench, '2026-03-01T10:00:00Z')])[1].sets[0].weight).toBe(135)
    expect(mergeLastTimes(held, [time(bench, '2026-03-03T10:00:00Z')])[1].sets[0].weight).toBe(185)
  })
})

describe('lastTimeWords', () => {
  const t = i18n.t.bind(i18n)
  const found = lastSetFor({ 1: { ...time(bench, '2020-03-01T23:30:00Z'), tz_offset_minutes: 60 } }, 1, [{}], 0)

  it('says the set and, to a screen reader, its own recorded day', () => {
    expect(lastTimeWords(found, { unit: 'lb', t })).toEqual({
      text: 'Last time 185 lb × 8',
      label: 'Last time, Mar 2, 2020: 185 lb × 8',
    })
  })

  it('says nothing in a unit that is not known, but still counts reps', () => {
    expect(lastTimeWords(found, { unit: '', t })).toBeNull()
    const reps = lastSetFor({ 1: time([set({ reps: 12 })]) }, 1, [{}], 0)
    expect(lastTimeWords(reps, { unit: '', t })?.text).toBe('Last time 12 reps')
  })
})

it('an added set keeps the mark, so last time is never called the target', () => {
  const session = createWorkoutSession(createMemoryStorage())
  session.getState().startSession('A', fillFromLast([exercise('time', {})], { 1: time([set({ duration: 30 })]) }))
  session.getState().addSet(0)
  expect(session.getState().session!.exercises[0].sets[1]).toMatchObject({ target_duration: 30, target_from_last: true })
})

// A session with these exercises, and "Add set" reading this last time.
const running = (ex: ActiveSessionExercise[], sets: LastSet[]) => {
  const last = { 1: time(sets) }
  const session = createWorkoutSession(createMemoryStorage(), { lastTimes: () => last })
  session.getState().startSession('A', fillFromLast(ex, last))
  return session
}
const rows = (s: ReturnType<typeof running>, i = 0) => s.getState().session!.exercises[i].sets
const ramp = [set({ weight: 135, reps: 5 }), set({ weight: 185, reps: 4 }), set({ weight: 205, reps: 3 })]

describe('Add set', () => {
  it('takes last time\'s set at its own position, then copies past the end', () => {
    const s = running([exercise('weight_reps', {})], ramp)
    for (let i = 0; i < 3; i++) s.getState().addSet(0)
    expect(rows(s).map((r) => [r.actual_weight, r.actual_reps])).toEqual([[135, 5], [185, 4], [205, 3], [205, 3]])
  })

  it('copies a row the person changed', () => {
    const s = running([exercise('weight_reps', {})], ramp)
    s.getState().updateSet(0, 0, 'actual_weight', 140)
    s.getState().addSet(0)
    expect(rows(s)[1].actual_weight).toBe(140)
  })

  it('does the same for holds and runs, and copies once one is logged', () => {
    const holds = running([exercise('time', {})], [set({ duration: 30 }), set({ duration: 60 })])
    holds.getState().addSet(0)
    expect(rows(holds)[1]).toMatchObject({ target_duration: 60, target_from_last: true })
    const runs = running([exercise('distance_time', {})], [set({ distance: 1000, duration: 300 }), set({ distance: 2000, duration: 700 })])
    runs.getState().addSet(0)
    expect(rows(runs)[1]).toMatchObject({ target_distance: 2000, target_duration: 700 })
    const logged = running([exercise('time', {})], [set({ duration: 30 }), set({ duration: 60 })])
    logged.getState().updateSet(0, 0, 'duration', 45)
    logged.getState().addSet(0)
    expect(rows(logged)[1].target_duration).toBe(30)
  })

  it('keeps a program target and takes only what it leaves open from the next position', () => {
    const s = running([exercise('weight_reps', { target_reps: 6, actual_reps: 6 })], ramp)
    s.getState().addSet(0)
    expect(rows(s)[1]).toMatchObject({ target_reps: 6, actual_reps: 6, actual_weight: 185 })
  })
})

it('a second block of an exercise carries on after the first', () => {
  const block = () => exercise('weight_reps', { is_warmup: true }, {})
  const out = fillFromLast([block(), block()], { 1: time(ramp) })
  expect(out.map((e) => e.sets[1].actual_weight)).toEqual([135, 185])
  const s = running([exercise('weight_reps', {}), exercise('weight_reps', {})], ramp)
  s.getState().addSet(1)
  expect(rows(s, 1).map((r) => r.actual_weight)).toEqual([185, 205])
})

it('saves what was filled in, and only that', () => {
  const s = running([exercise('weight_reps', {})], ramp)
  s.getState().completeSet(0, 0)
  expect(s.getState().buildPayload().exercises[0].sets[0]).toMatchObject({ weight: 135, reps: 5 })
  const holds = running([exercise('time', {})], [set({ duration: 30 })])
  holds.getState().completeSet(0, 0)
  expect(holds.getState().buildPayload().exercises[0].sets[0]).toMatchObject({ duration: 30 })
})

it('stops showing last time\'s other figure once one of the pair is logged', () => {
  const [run] = filled(exercise('distance_time', {}), [set({ duration: 600, distance: 2000 })])
  expect(shownTarget(run).target_distance).toBe(2000)
  expect(shownTarget({ ...run, duration: 500 }).target_distance).toBeUndefined()
  expect(shownTarget({ ...blankSessionSet(1), target_distance: 5000, duration: 500 }).target_distance).toBe(5000)
})

it('knows a set that would save a figure nobody saw', () => {
  const one = (type: string, held: Partial<LastSet>) => filled(exercise(type, {}), [set(held)])[0]
  expect(savesUnseenFigure(one('weight_reps', { weight: 100, reps: 5 }))).toBe(true)
  expect(savesUnseenFigure(one('distance_time', { distance: 1000 }))).toBe(true)
  expect(savesUnseenFigure({ ...one('distance_time', { distance: 1000 }), duration: 60 })).toBe(false)
  expect(savesUnseenFigure(one('time', { duration: 30 }))).toBe(false)
  expect(savesUnseenFigure(one('reps', { reps: 5 }))).toBe(false)
  expect(savesUnseenFigure({ ...blankSessionSet(1), target_weight: 100, actual_weight: 100 })).toBe(false)
})

// A heavy day done, then a lighter copy of it that asks for tens and names no weight.
describe('a weight for far more reps than it was lifted for', () => {
  const heavy = [set({ weight: 226, reps: 5 }), set({ weight: 242.5, reps: 4 }), set({ weight: 259, reps: 3 })]
  const asked = (reps: number, n = 3) => exercise('weight_reps', ...Array.from({ length: n }, () => ({ target_reps: reps, actual_reps: reps })))
  const weights = (sets: { actual_weight: number }[]) => sets.map((x) => x.actual_weight)

  it('is not offered: the set is left to ask, with last time still there to read', () => {
    const out = filled(asked(10), heavy)
    expect(weights(out)).toEqual([0, 0, 0])
    expect(out[0].actual_reps).toBe(10)
    expect(lastSetFor({ 1: time(heavy) }, 1, out, 1)?.set).toMatchObject({ weight: 242.5, reps: 4 })
  })

  it('is offered for two more at most, and for the same or fewer', () => {
    expect(weights(filled(asked(7), heavy))).toEqual([226, 0, 0])
    expect(weights(filled(asked(5), heavy))).toEqual([226, 242.5, 259])
    expect(weights(filled(asked(3), heavy))).toEqual([226, 242.5, 259])
  })

  it('goes by the most reps done with that weight or more, so a tired last set still gets it', () => {
    const straight = [set({ weight: 100, reps: 10 }), set({ weight: 100, reps: 8 }), set({ weight: 100, reps: 6 })]
    expect(weights(filled(asked(10), straight))).toEqual([100, 100, 100])
  })

  it('leaves a planned weight, a set without planned reps and a warm-up as they were', () => {
    const [planned] = filled(exercise('weight_reps', { target_reps: 10, actual_reps: 10, target_weight: 90, actual_weight: 90 }), heavy)
    expect(planned.actual_weight).toBe(90)
    const [open] = filled(exercise('weight_reps', {}), heavy)
    expect([open.actual_weight, open.actual_reps]).toEqual([226, 5])
    const [warm, first] = filled(exercise('weight_reps', { is_warmup: true, target_reps: 10, actual_reps: 10 }, { target_reps: 5, actual_reps: 5 }), heavy)
    expect([warm.actual_weight, first.actual_weight]).toEqual([0, 226])
  })

  it('is not offered as extra weight on a bodyweight lift either', () => {
    expect(weights(filled(asked(12, 1), [set({ weight: 22, reps: 8 })]))).toEqual([0])
  })

  it('changes nothing for holds and carries', () => {
    const [carry] = filled(exercise('time_weight', { target_duration: 120 }), [set({ weight: 50, duration: 30 })])
    expect(carry.actual_weight).toBe(50)
  })

  it('once given on the first set goes along to the others, and to an added one', () => {
    const s = running([asked(10)], heavy)
    s.getState().updateSet(0, 0, 'actual_weight', 155)
    expect(weights(rows(s))).toEqual([155, 155, 155])
    s.getState().addSet(0)
    expect(weights(rows(s))).toEqual([155, 155, 155, 155])
  })

  it('an added set keeps the weight of the one before it, not a heavier one from last time', () => {
    const s = running([asked(7, 1)], heavy)
    s.getState().addSet(0)
    expect(weights(rows(s))).toEqual([226, 226])
  })
})
