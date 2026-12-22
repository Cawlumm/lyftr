import { i18n } from '../i18n'
import type { ActiveSessionExercise, LastTime, LastSet } from '../types'
import { blankSessionSet, createWorkoutSession } from '../stores/workoutSession'
import { createMemoryStorage } from '../testing/memoryStorage'
import { fillFromLast, lastSetFor, lastTimesOfPayload, lastTimeWords, mergeLastTimes, planTarget } from './lastSets'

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
