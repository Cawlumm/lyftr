import type { Workout } from '../types'
import { addDays } from './dateUtils'
import { bestsFromWorkouts, compareLifts, looksBack, newBests, rackLifts as rack, towerOf, trainingSummary, type Range } from './training'

const TODAY = '2026-12-22'
let id = 0
type Sets = [number, number, boolean?][]
const ex = (eid: number, equipment: string, sets: Sets, extra: object = {}) => ({
  exercise_id: eid,
  exercise: { id: eid, name: `E${eid}`, equipment, muscle_group: 'chest', ...extra },
  sets: sets.map(([weight, reps, warm], i) => ({ set_number: i + 1, weight, reps, is_warmup: !!warm })),
})
const wo = (ago: number, exercises: ReturnType<typeof ex>[], name = 'Push A') => ({
  id: ++id, name, started_at: `${addDays(TODAY, -ago)}T12:00:00Z`, tz_offset_minutes: 0, duration: 60, exercises,
}) as unknown as Workout

const rackLifts = (list: Workout[], today: string, range: Range) => rack(bestsFromWorkouts(list, today), range)

describe('rackLifts', () => {
  const history = [
    wo(1, [ex(1, 'barbell', [[190, 8], [200, 1], [300, 5, true]]), ex(2, 'body-only', [[0, 9]]), ex(3, 'machine', [[340, 10]])]),
    wo(84, [ex(1, 'barbell', [[175, 8]]), ex(2, 'body-only', [[0, 6]]), ex(3, 'machine', [[400, 1]])]),
  ]

  it('draws the set of the highest estimate, as really lifted, then and now', () => {
    const bench = rackLifts(history, TODAY, 't').find((l) => l.exerciseId === 1)!
    expect(bench.looks.now).toEqual({ weight: 190, reps: 8 })
    expect(bench.looks.t).toEqual({ weight: 175, reps: 8 })
    expect(bench.looks.y).toBeUndefined()
  })

  it('hangs heaviest on top and bodyweight last, each as what it is done with', () => {
    expect(rackLifts(history, TODAY, 't').map((l) => [l.exerciseId, l.picture])).toEqual([[3, 'press'], [1, 'bar'], [2, 'mat']])
    expect(rackLifts(history, TODAY, 't')[0].heaviest).toBe(400)
  })

  it('keeps the four with the most sets and leaves out time, distance and unweighted bars', () => {
    const many = wo(0, [
      ...[1, 2, 3, 4, 5].map((n) => ex(n, 'dumbbell', Array.from({ length: n }, () => [50, 5] as [number, number]))),
      ex(6, 'body-only', [[0, 60]], { tracking_type: 'time' }),
      ex(7, 'barbell', [[0, 9], [0, 9], [0, 9], [0, 9], [0, 9], [0, 9]]),
    ])
    expect(rackLifts([many], TODAY, 't').map((l) => l.exerciseId).sort()).toEqual([2, 3, 4, 5])
  })

  it('hangs what the server answers, then and now', () => {
    const answered = {
      exercise_id: 9, name: 'Bench', equipment: 'barbell', bodyweight: false, best_set: null, heaviest: 225,
      now: { weight: 190, reps: 8, day: TODAY }, ago_52: { weight: 135, reps: 8, day: TODAY }, sets_4: 4, sets_12: 12, sets_52: 50,
    }
    const [lift] = rack([answered, { ...answered, exercise_id: 10, now: undefined }], 't')
    expect(lift).toMatchObject({ exerciseId: 9, picture: 'bar', sets: 12, heaviest: 225, looks: { now: { weight: 190, reps: 8 }, y: { weight: 135, reps: 8 } } })
    expect(rack([answered, { ...answered, exercise_id: 10, now: undefined }], 't')).toHaveLength(1)
  })

  it('claims heavier or more reps, never a higher estimate alone', () => {
    const two = (now: [number, number], then: [number, number]) =>
      compareLifts(rackLifts([wo(1, [ex(1, 'barbell', [now])]), wo(84, [ex(1, 'barbell', [then])])], TODAY, 't'), 't')
    expect(two([100, 8], [95, 6])).toEqual({ compared: 1, up: 1, moreReps: 0 })
    expect(two([190, 8], [190, 6])).toEqual({ compared: 1, up: 0, moreReps: 1 })
    expect(two([185, 8], [190, 6])).toEqual({ compared: 1, up: 0, moreReps: 0 })
  })

  it('has no look back without two dates', () => {
    expect(looksBack(rackLifts([wo(1, [ex(1, 'barbell', [[95, 8]])])], TODAY, 't'))).toEqual([])
    expect(looksBack(rackLifts(history, TODAY, 't'))).toEqual(['t'])
  })
})

describe('towerOf', () => {
  const list = [wo(1, [ex(1, 'barbell', [[100, 10]])], 'Push A'), wo(3, [ex(1, 'barbell', [[100, 5]])], 'Pull A'), wo(8, [ex(2, 'body-only', [[0, 9]])], 'Push B'), wo(40, [ex(1, 'barbell', [[50, 10]])])]

  it('has a plate for each workout, newest first, one colour for a kind of day', () => {
    const t = towerOf(list, TODAY, 'm')
    expect(t.plates.map((p) => [p.name, p.lbs, p.colour])).toEqual([['Push A', 1000, 0], ['Pull A', 500, 1], ['Push B', 0, 0]])
    expect(t).toMatchObject({ workouts: 3, lbs: 1500, before: [500] })
  })

  it('has a plate for each week of a year, and nothing before it', () => {
    const t = towerOf(list, TODAY, 'y')
    // The 19th and the 14th are one Monday-based week.
    expect(t.plates.map((p) => p.workouts)).toEqual([1, 2, 1])
    expect(t).toMatchObject({ workouts: 4, lbs: 2000, before: [] })
  })
})

describe('newBests and trainingSummary', () => {
  const list = [
    wo(30, [ex(1, 'barbell', [[100, 8]])]), wo(20, [ex(1, 'barbell', [[105, 3]])]), wo(10, [ex(1, 'barbell', [[105, 8]])]),
    wo(2, [ex(1, 'barbell', [[110, 1]]), ex(2, 'body-only', [[0, 5]], { muscle_group: 'back' })]),
  ]

  it('counts a heavier weight, not the first time and not an equal one', () => {
    expect(newBests(list).map((b) => [b.exerciseId, b.set.weight])).toEqual([[1, 110], [1, 105]])
  })

  it('sums sets by muscle and averages over the weeks trained in', () => {
    const s = trainingSummary(list, TODAY, 't')
    expect(s.muscles).toEqual([{ muscle: 'chest', sets: 4 }, { muscle: 'back', sets: 1 }])
    expect(s.exercises).toBe(2)
    expect(s.perWeek).toBe(0.9)
  })
})
