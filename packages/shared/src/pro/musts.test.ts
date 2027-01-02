// The faults of the second review, each as the case that showed it.

import { displayWeight } from '../utils/weight'
import { planMinutes } from '../utils/planMinutes'
import roles from '../utils/starterPlans.json'
import type { Exercise } from '../types'
import { forecast, startRun, thisWeek } from './ahead'
import { changeWeek, keepChange, type Wish } from './different'
import { day, deepFreeze, done, exercise, kg, kgGear, lift, MONDAY, program, programDay, realCatalog, sets, times, workout } from './fixtures'
import type { Ahead, Change, Program, Trained, Week } from './types'

const catalog = realCatalog()
const named = (name: string): Exercise => {
  const found = catalog.find((e) => e.name.toLowerCase() === name.toLowerCase())
  if (!found) throw new Error(`no ${name} in the list`)
  return found
}
const run = (p: Program, weeks: 6 | 8 = 6): Ahead => ({ v: 1, run: startRun(p, MONDAY, { weeks }), change: null })
const see = (p: Program, a: Ahead, history: Trained[], today: string): Week =>
  thisWeek(deepFreeze(p), deepFreeze(a), deepFreeze(history), kgGear, today)
/** [repetitions or seconds, kg] a set of one lift of a day. */
const asked = (w: Week, d = 0, l = 0) =>
  w.days[d].exercises[l].sets.map((s) => [s.target_duration || s.target_reps, displayWeight(s.target_weight, 'kg')])
const all = (n: number, reps: number, weight: number) => Array.from({ length: n }, () => [reps, weight])
const bench = exercise(1, 'chest')
const flat = (n = 3, reps = 8, weight = 60) => program([programDay(1, [lift(bench, sets(n, reps, kg(weight)), { id: 201 })])])
const benched = (on: string, reps: number, weight = 60, count = 3, dayId = 1) =>
  workout(on, [done(1, ...times(count, reps, kg(weight)))], { program_day_id: dayId })
/** A change that has been trained under, as the phone keeps it. */
const kept = (p: Program, wish: Wish, from: string, to: string): Change =>
  keepChange(changeWeek(p, wish, [], catalog, from, roles), wish, from, to)
const past = (a: Ahead, ...changes: Change[]): Ahead => ({ ...a, past: changes } as Ahead)

describe('1: another place offers nothing unsafe or impossible', () => {
  const at = (names: string[], place: string[], reps = 8) => changeWeek(
    program([programDay(1, names.map((n) => lift(named(n), sets(3, reps, kg(40)))))]),
    { place }, [], catalog, MONDAY, roles,
  )[0]
  const offered = (names: string[], place: string[]) => at(names, place).exercises.map((e) => e.exercise.name.toLowerCase())
  const none = (list: string[], pattern: RegExp) => expect(list.filter((n) => pattern.test(n))).toEqual([])

  it('no handstand push-ups for a press or a face pull without gear', () => {
    none(offered(['Standing Military Press'], []), /handstand/)
    none(offered(['Face Pull'], []), /handstand/)
  })

  it('no jumps for a squat', () => {
    none(offered(['Barbell Full Squat'], ['dumbbell']), /jump|bound|hop/)
    none(offered(['Barbell Full Squat'], []), /jump|bound|hop/)
  })

  it('no pull-ups for a pulldown', () => {
    none(offered(['Wide-Grip Lat Pulldown'], ['dumbbell']), /pull-?up|chin/)
  })

  it('nothing that needs a bench where there is none', () => {
    none(offered(['Barbell Bench Press - Medium Grip', 'Bent Over Barbell Row', 'Standing Military Press'], ['dumbbell']),
      /^dumbbell bench press|incline|decline|seated|^dumbbell shoulder press/)
  })

  it('no planned pull-up where there is no bar', () => {
    none(offered(['Pullups'], ['dumbbell']), /pull-?up|chin/)
  })
})

describe('2: the weights there are', () => {
  const place = ['dumbbell', 'bench']

  it('caps the dumbbell and asks more repetitions', () => {
    const p = program([programDay(1, [lift(named('Dumbbell Bench Press'), sets(3, 8, kg(32.5)))])])
    const wish = { place, upTo: { dumbbell: kg(20) } } as Wish
    const [d] = changeWeek(p, wish, [], catalog, MONDAY, roles)
    expect(d.exercises[0].sets.map((s) => displayWeight(s.target_weight, 'kg'))).toEqual([20, 20, 20])
    expect(d.exercises[0].sets[0].target_reps).toBeGreaterThan(8)
  })

  it('asks more of a dumbbell standing in for a bar, and says how heavy it may be', () => {
    const p = program([programDay(1, [lift(named('Barbell Squat'), sets(5, 5, kg(100)))])])
    const wish = { place, upTo: { dumbbell: kg(20) } } as Wish
    const [d] = changeWeek(p, wish, [], catalog, MONDAY, roles)
    expect(d.exercises[0].sets[0].target_reps).toBeGreaterThan(5)
    expect(d.exercises[0]).toMatchObject({ most: kg(20) })
  })
})

describe('3: a missed eased workout never leads to a heavier ask', () => {
  it('starts again from the eased weight', () => {
    const history = [benched(day(0), 8), benched(day(1), 9), benched(day(6), 4, 55, 2), benched(day(7), 4, 57.5)]
    expect(asked(see(flat(), run(flat()), history, day(8, 2)))).toEqual(all(3, 8, 55))
  })
})

describe('4: a new run begun after a long break', () => {
  it('does not ask for another new run, and forecasts all of it', () => {
    const history = [benched(day(-15), 8)]
    expect(see(flat(), run(flat()), history, MONDAY).newRun).toBeUndefined()
    expect(forecast(flat(), run(flat()), history, kgGear, MONDAY)).toHaveLength(6)
  })
})

describe('5: what a person lowers or raises by hand wins', () => {
  it('fewer repetitions, mid-run', () => {
    const a = run(flat(3, 10))
    expect(asked(see(flat(3, 5), a, [benched(day(0), 10)], day(1)))).toEqual(all(3, 5, 60))
  })

  it('a shorter hold, before the run', () => {
    const plank = exercise(4, 'abdominals', 'body-only', { tracking_type: 'time' })
    const p = program([programDay(1, [lift(plank, sets(3, 0, 0, { target_duration: 20 }))])])
    const held = workout(day(-1), [{ ...done(4), sets: [1, 2, 3].map((n) => ({ set_number: n, reps: 0, weight: 0, duration: 60 })) }])
    expect(asked(see(p, run(p), [held], MONDAY))).toEqual(all(3, 20, 0))
  })

  it('fewer pull-ups, before the run', () => {
    const pull = exercise(3, 'lats', 'body-only', { tracking_type: 'reps' })
    const p = program([programDay(1, [lift(pull, sets(3, 5, 0))])])
    expect(asked(see(p, run(p), [workout(day(-1), [done(3, ...times(3, 10, 0))])], MONDAY))).toEqual(all(3, 5, 0))
  })

  it('a weight taken away', () => {
    const p = program([programDay(1, [lift(bench, sets(3, 8, 0, { weight_cleared: true }), { id: 201 })])])
    expect(asked(see(p, run(flat()), [benched(day(0), 8)], day(1)))).toEqual(all(3, 8, 0))
  })

  it('a heavier weight', () => {
    expect(asked(see(flat(3, 8, 80), run(flat()), [benched(day(0), 8)], day(1)))).toEqual(all(3, 8, 80))
  })

  it('has a step down for bodyweight too', () => {
    const pull = exercise(3, 'lats', 'body-only', { tracking_type: 'reps' })
    const p = program([programDay(1, [lift(pull, sets(3, 11, 0))])])
    const history = [0, 1, 2].map((w) => workout(day(w), [done(3, ...times(3, 9, 0))]))
    expect(see(p, run(p), history, day(3)).lower).toMatchObject([{ exercise_id: 3, reps: 9 }])
  })
})

describe('6: less time done as asked is not failure', () => {
  it('offers nothing lower after three short weeks', () => {
    const short = kept(flat(), { minutes: 5 }, MONDAY, day(3, 6))
    const history = [1, 2, 3].map((w) => benched(day(w), 8, 60, 2))
    const week = see(flat(), past(run(flat()), short), history, day(4))
    expect(week.lower).toEqual([])
    expect(asked(week)).toEqual(all(3, 8, 60))
  })
})

describe('7: a merged day writes into the right lift', () => {
  it('leaves the heavy day alone after the light bench stood for both', () => {
    const p = program([
      programDay(1, [lift(bench, sets(3, 12, kg(60)), { id: 201 })]),
      programDay(2, [lift(bench, sets(3, 5, kg(100)), { id: 202 })]),
    ])
    const one = kept(p, { days: 1 }, MONDAY, day(0, 6))
    const week = see(p, past(run(p), one), [benched(day(0), 12, 60, 3, 2)], day(1))
    expect(asked(week, 1)).toEqual(all(3, 5, 100))
  })

  it('knows the lift was done, under the other day', () => {
    const p = program([
      programDay(1, [lift(bench, sets(3, 8, kg(60)), { id: 201 })]),
      programDay(2, [lift(exercise(5, 'quadriceps'), sets(3, 8, kg(80)), { id: 205 })]),
    ])
    const one = kept(p, { days: 1 }, MONDAY, day(3, 6))
    const history = [benched(day(-1), 8), ...[0, 1, 2, 3].map((w) => benched(day(w), 8, 60, 3, 2))]
    const [[, weight]] = asked(see(p, past(run(p, 8), one), history, day(4)))
    expect(weight).toBeGreaterThanOrEqual(60)
  })
})

describe('8: a kept change never overrides safety', () => {
  const change = kept(flat(), { minutes: 60 }, MONDAY, day(3, 6))
  const during = (p: Program, history: Trained[], today: string) => see(p, { ...run(flat()), change }, history, today)

  it('halves the sets after three weeks away', () => {
    const week = during(flat(), [benched(day(0), 8)], day(3, 1))
    expect([week.kind, asked(week)]).toEqual(['back', all(2, 8, 60)])
  })

  it('takes a weight lowered by hand at once', () => {
    expect(asked(during(flat(3, 8, 40), [benched(day(0), 8)], day(0, 2)))).toEqual(all(3, 8, 40))
  })
})

describe('9: fewer days never adds sets to a lift', () => {
  it('leaves a heavy single a single', () => {
    const p = program([
      programDay(1, [['Sumo Deadlift', 1], ['Barbell Bench Press - Medium Grip', 3], ['Bent Over Barbell Row', 3]]
        .map(([n, count]) => lift(named(n as string), sets(count as number, 5, kg(100))))),
      programDay(2, ['Barbell Squat', 'Standing Military Press', 'Wide-Grip Lat Pulldown'].map((n) => lift(named(n), sets(3, 5, kg(60))))),
    ])
    const [d] = changeWeek(p, { days: 1 }, [], catalog, MONDAY, roles)
    const planned = new Map(p.days.flatMap((x) => x.exercises).map((l) => [l.exercise_id, l.sets.length]))
    for (const l of d.exercises) expect(l.sets.length).toBeLessThanOrEqual(planned.get(l.exercise_id)!)
  })
})

describe('10: cardio and long holds take their time', () => {
  it('agrees with the plan page', () => {
    const p = program([programDay(1, [
      lift(exercise(30, 'quadriceps', 'machine', { tracking_type: 'distance_time', category: 'cardio' }), sets(1, 0, 0, { target_duration: 1800 })),
      lift(exercise(5, 'quadriceps'), sets(3, 8, kg(80))),
    ])])
    const [d] = changeWeek(p, { minutes: 60 }, [], [], MONDAY, roles)
    expect(Math.abs(d.minutes! - planMinutes(p.days[0]))).toBeLessThanOrEqual(3)
  })
})

describe('should fix', () => {
  const l = (e: Exercise, n = 3) => lift(e, sets(n, 8, kg(40)))
  const squat = named('Barbell Squat')
  const press = named('Standing Military Press')
  const row = named('Bent Over Barbell Row')
  const flatBench = named('Barbell Bench Press - Medium Grip')
  const hinge = named('Romanian Deadlift')
  const lunge = named('Dumbbell Lunges')
  const curl = named('Barbell Curl')
  const calf = named('Standing Calf Raises')

  it('four days into two keeps the big lifts', () => {
    const p = program([
      programDay(1, [l(squat), l(flatBench), l(curl), l(calf)]),
      programDay(2, [l(row), l(press), l(hinge)]),
      programDay(3, [l(flatBench), l(named('Wide-Grip Lat Pulldown')), l(squat)]),
      programDay(4, [l(hinge), l(press), l(row), l(curl)]),
    ])
    const two = changeWeek(p, { days: 2 }, [], catalog, MONDAY, roles)
    const ids = two.flatMap((d) => d.exercises.map((e) => e.exercise_id))
    expect(ids).not.toContain(curl.id)
    expect(ids).not.toContain(calf.id)
  })

  it('twenty minutes is twenty minutes', () => {
    const p = program([programDay(1, [squat, hinge, lunge, flatBench, row, press].map((e) => l(e)))])
    const [d] = changeWeek(p, { minutes: 20 }, [], catalog, MONDAY, roles)
    expect(d.minutes).toBeLessThanOrEqual(20)
    expect(d).toMatchObject({ met: true })
  })

  it.each([
    ['one lighter last set', [[8, 60], [8, 60], [8, 50]]],
    ['sets worked up', [[8, 40], [8, 50], [8, 60]]],
  ])('%s holds the weight', (_, rows) => {
    const did = workout(day(0), [done(1, ...rows.map(([r, w]) => [r, kg(w)] as [number, number]))])
    expect(asked(see(flat(), run(flat()), [did], day(1)))).toEqual(all(3, 8, 60))
  })

  it('ten weeks away is fewer sets too', () => {
    const pull = exercise(3, 'lats', 'body-only', { tracking_type: 'reps' })
    const p = program([programDay(1, [lift(pull, sets(4, 8, 0))])])
    expect(see(p, run(p), [workout(day(0), [done(3, ...times(4, 8, 0))])], day(15)).days[0].exercises[0].sets).toHaveLength(2)
  })

  it('says when a day has nothing left', () => {
    const p = program([programDay(1, [l(curl)])])
    const [d] = changeWeek(p, { place: [] }, [], catalog, MONDAY, roles)
    expect(d).toMatchObject({ exercises: [], startable: false, met: false })
  })
})
