import { thisWeek } from './ahead'
import roles from '../utils/starterPlans.json'
import { changeWeek, groupOfMuscle, keepChange } from './different'
import { planSeconds } from '../utils/planMinutes'
import { ownPace } from './pace'
import { day, deepFreeze, done, exercise, kg, kgGear, lift, MONDAY, program, programDay, sets, times, workout } from './fixtures'
import { workoutDay } from '../utils/dateUtils'
import type { ChangedDay } from './types'

const squat = exercise(1, 'quadriceps', 'barbell', { name: 'Barbell Squat' })
const bench = exercise(2, 'chest', 'barbell', { name: 'Barbell Bench Press - Medium Grip' })
const row = exercise(3, 'middle-back', 'barbell', { name: 'Bent Over Barbell Row' })
const curl = exercise(4, 'biceps', 'dumbbell')
const calf = exercise(5, 'calves', 'machine')
const press = exercise(6, 'shoulders', 'dumbbell')
const pulldown = exercise(7, 'lats', 'cable')
const hinge = exercise(8, 'hamstrings', 'barbell')

const l = (e: typeof squat, n = 3) => lift(e, sets(n, 8, kg(40)))
const four = () => program([
  programDay(1, [l(squat), l(bench), l(curl), l(calf)]),
  programDay(2, [l(row), l(press), l(hinge)]),
  programDay(3, [l(bench), l(pulldown), l(squat)]),
  programDay(4, [l(hinge), l(press), l(row), l(curl)]),
])
const names = (d: ChangedDay) => d.exercises.map((e) => e.exercise_id)
const setsIn = (days: ChangedDay[], group: string) => days.flatMap((d) => d.exercises)
  .filter((e) => groupOfMuscle(e.exercise.muscle_group) === group).reduce((n, e) => n + e.sets.length, 0)

describe('fewer days', () => {
  const two = changeWeek(deepFreeze(four()), { days: 2 }, [], [], MONDAY, roles)

  it('gives each workout legs, a push and a pull, never a lift twice', () => {
    expect(two).toHaveLength(2)
    for (const d of two) {
      const groups = d.exercises.map((e) => groupOfMuscle(e.exercise.muscle_group))
      expect(groups).toEqual(expect.arrayContaining(['legs', 'push', 'pull']))
      expect(new Set(names(d)).size).toBe(d.exercises.length)
      expect(d.exercises.length).toBeLessThanOrEqual(4)
    }
  })

  it('is saved as the last day it covers', () => {
    expect(two.map((d) => [d.id, d.covers])).toEqual([[2, ['1', '2']], [4, ['3', '4']]])
  })

  it('only takes the days still due, in the round’s order', () => {
    const p = { ...four(), current_day_index: 2, done_day_ids: [1, 2] }
    expect(changeWeek(p, { days: 1 }, [], [], MONDAY, roles).map((d) => d.covers)).toEqual([['3', '4']])
  })

  it('never makes more days than were due', () => {
    expect(changeWeek(four(), { days: 6 }, [], [], MONDAY, roles)).toHaveLength(4)
  })

  it('keeps two lifts of each group where five a workout allow it, and adds no sets', () => {
    const p = program([programDay(1, [l(squat, 2), l(bench, 2), l(row, 2)]), programDay(2, [l(hinge, 2), l(press, 2), l(pulldown, 2)])])
    const one = changeWeek(p, { days: 1 }, [], [], MONDAY, roles)
    expect(one[0].exercises.map((e) => e.sets.length)).toEqual([2, 2, 2, 2, 2])
    for (const group of ['legs', 'push', 'pull']) expect(setsIn(one, group)).toBeGreaterThanOrEqual(2)
  })
})

describe('another place', () => {
  const gobletSquat = exercise(20, 'quadriceps', 'dumbbell', { name: 'Goblet Squat' })
  const dbBench = exercise(21, 'chest', 'dumbbell', { name: 'Dumbbell Bench Press' })
  const pushUp = exercise(22, 'chest', 'body-only', { name: 'Pushups', tracking_type: 'reps' })
  const dbRow = exercise(23, 'middle-back', 'dumbbell', { name: 'One-Arm Dumbbell Row' })
  const have = [squat, bench, row, curl, gobletSquat, dbBench, pushUp, dbRow]
  const p = program([programDay(1, [l(squat), l(bench), l(row), l(curl)])])

  it('keeps what is there, swaps the rest and carries no weight', () => {
    const [d] = changeWeek(deepFreeze(p), { place: ['dumbbell', 'bench'] }, [], have, MONDAY, roles)
    expect(names(d)).toEqual([20, 21, 23, 4])
    expect(d.exercises.slice(0, 3).flatMap((e) => e.sets.map((s) => [s.target_weight, s.id]))).toEqual(Array(9).fill([0, undefined]))
    expect(d.exercises[3]).toBe(p.days[0].exercises[3])
    expect(d.missing).toBeUndefined()
  })

  it('says so when nothing fits', () => {
    const [d] = changeWeek(p, { place: [] }, [], have, MONDAY, roles)
    expect(names(d)).toEqual([22])
    expect(d.missing?.map((m) => m.muscle)).toEqual(['quadriceps', 'middle-back', 'biceps'])
  })

  it('asks ten repetitions or more of bodyweight and bands', () => {
    const [d] = changeWeek(program([programDay(1, [l(exercise(9, 'chest'))])]), { place: [] }, [], [exercise(30, 'chest', 'body-only', { name: 'Pushups' })], MONDAY, roles)
    expect(d.exercises[0].sets[0].target_reps).toBe(10)
  })
})

describe('less time', () => {
  const p = program([programDay(1, [l(squat), l(bench), l(row), l(curl), l(calf)])])
  // Five minutes more, for the lighter sets before the squat.
  const at = (minutes: number) => changeWeek(deepFreeze(p), { minutes: minutes + 5 }, [], [], MONDAY, roles)[0]

  it('leaves small lifts out from the end first', () => {
    expect(names(at(36))).toEqual([1, 2, 3, 4])
  })

  it('then takes two sets a lift, then pairs a push with a pull, and says what it could not do', () => {
    expect(at(21).exercises.map((e) => e.sets.length)).toEqual([3, 3, 2])
    const short = at(12)
    expect(short.exercises.map((e) => e.sets.length)).toEqual([2, 2, 2])
    expect(short.exercises.map((e) => e.superset_group ?? null)).toEqual([null, 1, 1])
    expect(short.exercises.every((e) => e.rest_seconds! >= 60)).toBe(true)
    expect([short.minutes, short.met]).toEqual([18, false])
  })

  it('counts with the person’s own pace', () => {
    const slow = workout(day(0), [done(1, ...times(3, 8, kg(40)))], { duration: 810 })
    expect(planSeconds(slow.exercises)).toBe(450)
    expect(ownPace([slow], 1, day(1), workoutDay)).toBeCloseTo(810 / 450)
    expect(ownPace([slow], 2, day(1), workoutDay)).toBeNull()
  })
})

describe('keeping a change', () => {
  const p = deepFreeze(four())
  const change = keepChange(changeWeek(p, { days: 2 }, [], [], MONDAY, roles), { days: 2 }, day(0, 2))

  it('holds to Sunday, then the plan is back as it was', () => {
    expect([change.from, change.to, change.kind]).toEqual([day(0, 2), day(0, 6), ['days']])
    const ahead = { v: 1 as const, run: null, change }
    expect(thisWeek(p, ahead, [], kgGear, day(0, 3)).days.map((d) => d.id)).toEqual([2, 4])
    expect(thisWeek(p, ahead, [], kgGear, day(1)).days).toBe(p.days)
  })

  it('never holds longer than four weeks, and undo gives back the same object', () => {
    expect(keepChange([], { place: [] }, MONDAY, day(9)).to).toBe(day(3, 6))
    expect(thisWeek(p, { v: 1, run: null, change: null }, [], kgGear, day(0, 3)).days).toBe(p.days)
    expect(thisWeek(p, null, [], kgGear, day(0, 3)).days).toBe(p.days)
  })
})
