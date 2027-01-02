// How a lift's past is read. Every case here once asked for too much.

import { displayWeight } from '../utils/weight'
import roles from '../utils/starterPlans.json'
import { forecast, noteTargets, startRun, thisWeek } from './ahead'
import { changeWeek } from './different'
import { day, deepFreeze, done, exercise, kg, kgGear, lift, MONDAY, program, programDay, sets, times, workout } from './fixtures'
import type { Ahead, Program, Trained, Week } from './types'

const bench = exercise(1, 'chest')
const squat = exercise(5, 'quadriceps')
const run = (p: Program): Ahead => ({ v: 1, run: startRun(p, MONDAY, { weeks: 6 }), change: null })
const see = (p: Program, history: Trained[], today: string, a = run(p)): Week =>
  thisWeek(deepFreeze(p), deepFreeze(a), deepFreeze(history), kgGear, today)
/** [repetitions, kg] a set of one lift. */
const asked = (w: Week, d = 0, l = 0) => w.days[d].exercises[l].sets.map((s) => [s.target_reps, displayWeight(s.target_weight, 'kg')])
const all = (n: number, reps: number, weight: number) => Array.from({ length: n }, () => [reps, weight])
const did = (on: string, rows: [number, number][], extra: Partial<Trained> = {}) =>
  workout(on, [done(1, ...rows.map(([r, w]) => [r, kg(w)] as [number, number]))], extra)
const flat = (n = 3, reps = 8, weight = 60) => program([programDay(1, [lift(bench, sets(n, reps, kg(weight)), { id: 201 })])])

describe('1: one heavy set never becomes every set', () => {
  it('leaves a single on top alone', () => {
    expect(asked(see(flat(), [did(day(0), [...times(3, 8, 60), [1, 100]])], day(1)))).toEqual(all(3, 9, 60))
  })

  it('does not take the top of sets worked up', () => {
    expect(asked(see(flat(), [did(day(-1), [[10, 60], [8, 70], [6, 80]])], MONDAY))).toEqual(all(3, 8, 60))
  })

  it('is not moved by a single weeks ago', () => {
    const history = [did(day(0), [[1, 100]]), ...[1, 2, 3].map((w) => did(day(w), times(3, 8, 60)))]
    const week = see(flat(), history, day(4))
    expect(asked(week)).toEqual(all(3, 9, 60))
  })
})

describe('5: what was done lately beats what was done long ago', () => {
  it('does not bring back a year-old full workout', () => {
    const p = flat(5, 5)
    const lately = Array.from({ length: 10 }, (_, w) => did(day(-10 + w), times(3, 5, 60)))
    expect(asked(see(p, [did(day(-52), times(5, 5, 100)), ...lately], MONDAY))).toEqual(all(5, 5, 60))
  })

  it('eases a lift not done for weeks, however much else was trained', () => {
    const p = program([programDay(1, [lift(bench, sets(3, 8, kg(100)))])])
    const other = Array.from({ length: 30 }, (_, w) => workout(day(-29 + w), [done(5, ...times(3, 8, kg(140)))], { program_id: 2 }))
    const history = [did(day(-30), times(3, 8, 100)), ...other]
    expect(asked(see(p, history, MONDAY))).toEqual(all(2, 8, 80))
    expect(asked(see(p, [did(day(-6), times(3, 8, 100)), ...other], MONDAY))).toEqual(all(3, 8, 90))
  })
})

describe('2: there is a way down', () => {
  const week = (w: number, weight: number, n = 3, reps = 8) => did(day(w), times(n, reps, weight))

  it('follows a target lowered by hand before the run', () => {
    expect(asked(see(flat(3, 8, 40), [week(-1, 60)], MONDAY))).toEqual(all(3, 8, 40))
  })

  it('follows a target lowered during the run, before and after it was lifted', () => {
    const before = flat()
    const lowered = flat(3, 8, 40)
    expect(asked(see(lowered, [week(0, 60)], day(1), run(before)))).toEqual(all(3, 8, 40))
    const a = run(before)
    const saved = { ...a, run: noteTargets(lowered, a.run!, [week(0, 60)], day(1)) }
    expect(asked(see(lowered, [week(0, 60), week(1, 40), week(2, 40, 3, 9)], day(3), saved))).toEqual(all(3, 10, 40))
  })

  it('takes the offered step down once it is in the program', () => {
    const history = [week(0, 60), week(1, 60, 3, 6), week(2, 60, 3, 6), week(3, 60, 3, 6)]
    expect(see(flat(), history, day(4)).lower.map((l) => displayWeight(l.weight, 'kg'))).toEqual([57.5])
    const taken = flat(3, 8, 57.5)
    expect(asked(see(taken, history, day(4), run(flat())))).toEqual(all(3, 8, 57.5))
    const long = run(flat())
    const saved = noteTargets(taken, long.run!, history, day(4))
    const after = see(taken, [...history, week(4, 57.5)], day(5), { ...long, run: { ...saved, easier: false } })
    expect([asked(after), after.lower]).toEqual([all(3, 9, 57.5), []])
  })

  it('follows a lighter workout', () => {
    expect(asked(see(flat(), [week(0, 60), week(1, 50)], day(2)))).toEqual(all(3, 9, 50))
    expect(asked(see(flat(), [week(0, 60), week(1, 50, 3, 6)], day(2)))).toEqual(all(3, 8, 50))
  })

  it('keeps a heavier weight that the free offer is still waiting on', () => {
    const offered = program([programDay(1, [lift(bench, sets(3, 8, kg(60), { suggested_reps: 8, suggested_weight: kg(70) }), { id: 201 })])])
    expect(asked(see(offered, [week(0, 70)], day(1)))).toEqual(all(3, 9, 70))
  })
})

describe('3: a lift on two days, or twice in a day, keeps its own weights', () => {
  const heavy = (weight = 100) => lift(bench, sets(3, 5, kg(weight)), { id: 201 })
  const light = (weight = 60) => lift(bench, sets(3, 12, kg(weight)), { id: 202 })

  it('does not hand the heavy day’s weight to the light day', () => {
    const p = program([programDay(1, [heavy()]), programDay(2, [light()])])
    const w = see(p, [did(day(0), times(3, 5, 100))], day(1))
    expect(asked(w, 1)).toEqual(all(3, 12, 60))
    expect(asked(see(p, [did(day(0), times(3, 5, 100), { program_day_id: null })], day(1)), 1)).toEqual(all(3, 12, 60))
  })

  it('does not drag the heavy day down to the light day’s weight', () => {
    const p = program([programDay(1, [heavy()]), programDay(2, [light()])])
    const history = [did(day(0), times(3, 12, 60), { program_day_id: 2 })]
    expect(asked(see(p, history, day(1)), 0)).toEqual(all(3, 5, 100))
  })

  it('reads two blocks of one day apart', () => {
    const p = program([programDay(1, [heavy(), light()])])
    const oneBlock = did(day(0), [...times(3, 5, 100), ...times(3, 12, 60)])
    const two = workout(day(0), [done(1, ...times(3, 5, kg(100))), done(1, ...times(3, 12, kg(60)))])
    for (const w of [oneBlock, two]) {
      const week = see(p, [w], day(1))
      expect([asked(week, 0, 0), asked(week, 0, 1)]).toEqual([all(3, 6, 100), all(3, 13, 60)])
    }
  })
})

describe('4: after ten weeks or more every lift comes back lighter', () => {
  const p = program([
    programDay(1, [lift(bench, sets(3, 8, kg(100)))]),
    programDay(2, [lift(squat, sets(3, 8, kg(140)))]),
  ])
  const lifted = (on: string, e: number, weight: number, id: number) => workout(on, [done(e, ...times(3, 8, kg(weight)))], { program_day_id: id })
  const before = [lifted(day(0), 1, 100, 1), lifted(day(0, 2), 5, 140, 2)]
  const back = day(30)
  const a = run(p)

  it('eases each lift the first time, on whatever day that is', () => {
    const first = see(p, before, back, a)
    expect([asked(first, 0), asked(first, 1), first.newRun]).toEqual([all(2, 8, 80), all(2, 8, 112.5), true])
    const later = see(p, [...before, lifted(back, 1, 80, 1)], day(30, 2), a)
    expect([asked(later, 0), asked(later, 1), later.newRun]).toEqual([all(2, 8, 80), all(2, 8, 112.5), true])
    const week = see(p, [...before, lifted(back, 1, 80, 1), lifted(day(30, 2), 5, 110, 2)], day(31), a)
    // A week after the first day back it goes on from what was lifted.
    expect(asked(week, 1)).toEqual(all(3, 9, 110))
  })

  it('forecasts nothing past the first week then', () => {
    expect(forecast(p, a, before, kgGear, back)).toHaveLength(1)
  })

  it('has no new run to offer after a short break', () => {
    expect(see(p, before, day(3), a).newRun).toBeUndefined()
  })
})

describe('7: half the sets keeps the heaviest ones', () => {
  const ramp = [...sets(1, 8, kg(40)), ...sets(1, 8, kg(50)), ...sets(1, 8, kg(60))]
  const p = program([programDay(1, [lift(bench, ramp, { id: 201 })])])
  const rampDone = (w: number) => did(day(w), [[8, 40], [8, 50], [8, 60]])
  const loads = (w: Week) => asked(w).map(([, weight]) => weight)

  it('in the easier week', () => {
    const week = see(p, [0, 1, 2, 3, 4].map(rampDone), day(5))
    expect(week.kind).toBe('easier')
    expect(loads(week)).toEqual([50, 60])
  })

  it('when there is less time', () => {
    const [d] = changeWeek(p, { minutes: 5 }, [], [], MONDAY, roles)
    expect(d.exercises[0].sets.map((s) => displayWeight(s.target_weight, 'kg'))).toEqual([50, 60])
  })

  it('never leaves a ramp set above the top one', () => {
    const week = see(p, [rampDone(-15)], MONDAY)
    expect(loads(week)).toEqual([40, 47.5])
  })

  it('keeps the order of a ramp that comes down', () => {
    const down = program([programDay(1, [lift(bench, [...sets(1, 8, kg(60)), ...sets(1, 8, kg(50)), ...sets(1, 8, kg(40))], { id: 201 })])])
    const [d] = changeWeek(down, { minutes: 5 }, [], [], MONDAY, roles)
    expect(d.exercises[0].sets.map((s) => displayWeight(s.target_weight, 'kg'))).toEqual([60, 50])
  })
})

describe('the second week back after four weeks or more', () => {
  const p = flat()
  const before = [did(day(0), times(3, 8, 60)), did(day(1), times(3, 9, 60))]
  const back = [did(day(6), times(2, 8, 55)), did(day(7), times(3, 8, 57.5))]

  it('says nothing about the next step: the ask goes on from before the break', () => {
    expect(asked(see(p, [...before, ...back], day(8, 2)))).toEqual(all(3, 10, 60))
  })
})

describe('after ten weeks, one heavy single on the first day back', () => {
  it('is not where the lifting starts again', () => {
    const history = [did(day(0), times(3, 8, 60)), did(day(12), [[8, 100]])]
    // With the free offer still waiting, the target holds nothing back.
    const p = program([programDay(1, [lift(bench, sets(3, 8, kg(60), { suggested_reps: 8, suggested_weight: kg(100) }), { id: 201 })])])
    expect(asked(see(p, history, day(13)))).toEqual(all(3, 8, 60))
  })
})
