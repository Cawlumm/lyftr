// What the screen and the storage slice build on: rows named by uid, the reason for each change, the
// day that is due, and the join of workouts and rounds.

import roles from '../utils/starterPlans.json'
import type { Program, ProgramRounds, Workout } from '../types'
import { startRun, thisWeek } from './ahead'
import { changeWeek, endChange, keepChange } from './different'
import { day, deepFreeze, done, exercise, kg, kgGear, lift, MONDAY, program, programDay, sets, times, workout } from './fixtures'
import { trained } from './trained'
import type { Ahead } from './types'

/** The same plan as one phone numbers it: rows and exercises have uids, numbers start at `n`. */
function phone(n: number) {
  const bench = exercise(n + 1, 'chest', 'barbell', { uid: 'bench' } as object)
  const squat = exercise(n + 2, 'quadriceps', 'barbell', { uid: 'squat' } as object)
  const row = (uid: string, e: typeof bench, weight: number) =>
    lift(e, sets(3, 8, kg(weight)).map((s, i) => ({ ...s, id: n + s.id!, uid: `${uid}-${i}` })), { id: n + e.id, uid } as object)
  const days = [
    { ...programDay(n + 1, [row('a', bench, 60)]), uid: 'mon' },
    { ...programDay(n + 2, [row('b', squat, 80)]), uid: 'thu' },
  ]
  const p: Program = program(days, { id: n + 9 })
  const on = (week: number) => workout(day(week), [done(bench.id, ...times(3, 8, kg(60)))], { program_id: p.id, program_day_id: days[0].id })
  return { p, on }
}

describe('a run and a change saved on one phone', () => {
  const one = phone(0)
  const two = phone(500)
  const run = startRun(one.p, MONDAY, { weeks: 6 })

  it('names rows and lifts by uid, never by number', () => {
    expect(Object.keys(run.targets)).toEqual(['a:bench', 'b:squat'])
    expect(changeWeek(one.p, { days: 1 }, [], [], MONDAY, roles)[0].covers).toEqual(['mon', 'thu'])
  })

  it('reads the same on another phone', () => {
    const ask = (x: ReturnType<typeof phone>) => thisWeek(x.p, { v: 1, run, change: null }, [x.on(0)], kgGear, day(1))
      .days.map((d) => d.exercises.map((l) => l.sets.map((s) => [s.target_reps, s.target_weight])))
    expect(ask(two)).toEqual(ask(one))
    expect(ask(two)[0][0][0][0]).toBe(9)
  })
})

describe('the day that is due', () => {
  const l = (id: number, muscle: string) => lift(exercise(id, muscle), sets(3, 8, kg(40)))
  const p = program(
    [1, 2, 3, 4].map((n) => programDay(n, [l(n * 10, 'quadriceps'), l(n * 10 + 1, 'chest')])),
    { current_day_index: 2, done_day_ids: [] },
  )

  it('is the plan’s own without a change', () => {
    expect(thisWeek(p, null, [], kgGear, MONDAY).due).toBe(3)
  })

  it('is the changed day that stands for it', () => {
    const change = keepChange(changeWeek({ ...p, current_day_index: 0 }, { days: 2 }, [], [], MONDAY, roles), { days: 2 }, MONDAY)
    const week = thisWeek(p, { v: 1, run: null, change }, [], kgGear, day(0, 2))
    expect(week.days.map((d) => d.id)).toEqual([2, 4])
    expect(week.due).toBe(4)
  })
})

describe('why', () => {
  const bench = exercise(1, 'chest')
  const p = program([programDay(1, [lift(bench, sets(3, 8, kg(60)), { id: 201 })])])
  const ahead: Ahead = { v: 1, run: startRun(p, MONDAY, { weeks: 6 }), change: null }
  const about = { lift: '201:1', exercise_id: 1 }
  const on = (week: number, reps: number) => workout(day(week), [done(1, ...times(3, reps, kg(60)))])
  const why = (history: ReturnType<typeof on>[], today: string) => thisWeek(deepFreeze(p), deepFreeze(ahead), history, kgGear, today).days[0].why

  it('says what moved a lift, from what to what', () => {
    expect(why([on(0, 8)], day(1))).toEqual([
      { ...about, code: 'more_reps', from: { weight: kg(60), reps: 8, sets: 3 }, to: { weight: kg(60), reps: 9, sets: 3 } },
    ])
    expect(why([on(0, 8), on(1, 6)], day(2))).toMatchObject([{ code: 'same_again', to: { reps: 9 } }])
    expect(why([], MONDAY)).toBeUndefined()
  })

  it('says how long the break was and which week back this is', () => {
    expect(why([on(0, 8)], day(5))).toMatchObject([{ code: 'back', days: 35, week: 1, from: { sets: 3 }, to: { sets: 2 } }])
  })

  it('says what a wish dropped, cut and left waiting', () => {
    const l = (id: number, muscle: string) => lift(exercise(id, muscle), sets(3, 8, kg(40)))
    const big = program([
      programDay(1, [l(1, 'quadriceps'), l(2, 'chest'), l(3, 'biceps'), l(4, 'calves')]),
      programDay(2, [l(5, 'lats'), l(6, 'shoulders'), l(7, 'hamstrings'), l(8, 'triceps')]),
    ])
    const [d] = changeWeek(big, { days: 1, minutes: 12 }, [], [], MONDAY, roles)
    expect(new Set(d.why.map((r) => r.code))).toEqual(new Set(['waits', 'dropped', 'sets_cut', 'paired']))
    // One lift each for legs, push and pull is the least; that is a minute more than asked.
    expect([d.minutes, d.met]).toEqual([13, false])
  })
})

describe('a stand-in in a kept change', () => {
  const p = program([programDay(1, [lift(exercise(1, 'chest', 'machine', { name: 'Machine Bench Press' }), sets(3, 8, kg(60)))])])
  const floor = exercise(2, 'chest', 'body-only', { name: 'Pushups' })
  const wish = { place: [] }
  const change = keepChange(changeWeek(p, wish, [], [floor], MONDAY, roles), wish, MONDAY)
  const shown = (plan: Program) => thisWeek(plan, { v: 1, run: null, change }, [], kgGear, MONDAY).days[0].exercises.map((l) => l.exercise_id)

  it('stays while the lift it stands for is in the plan, and gives way to what was put in for it', () => {
    expect(shown(p)).toEqual([2])
    expect(shown(program([programDay(1, [lift(exercise(3, 'lats'), sets(3, 8, kg(40)))])]))).toEqual([3])
  })
})

describe('putting a change away', () => {
  const p = program([programDay(1, [lift(exercise(1, 'chest'), sets(3, 8, kg(60)))])])
  const change = keepChange(changeWeek(p, { minutes: 5 }, [], [], MONDAY, roles), { minutes: 5 }, MONDAY)
  const ahead: Ahead = { v: 1, run: null, change }

  it('keeps what may have been trained under it', () => {
    const after = endChange(ahead, day(0, 2))
    expect([after.change, after.past?.map((c) => [c.from, c.to])]).toEqual([null, [[MONDAY, day(0, 2)]]])
    expect(endChange(after, day(0, 3))).toBe(after)
  })
})

describe('which workouts were this plan', () => {
  it('takes the program and day from the rounds', () => {
    const workouts = [{ id: 7 }, { id: 8 }] as Workout[]
    const rounds = [{ workouts: [{ workout_id: 7, program_day_id: 3 }] }] as unknown as ProgramRounds['rounds']
    expect(trained(workouts, rounds, 4)).toEqual([{ id: 7, program_id: 4, program_day_id: 3 }, { id: 8 }])
  })
})
