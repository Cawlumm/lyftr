// The awkward weeks, each as a row a person can read.

import roles from '../utils/starterPlans.json'
import { i18n } from '../i18n'
import { formatNumber } from '../utils/number'
import { displayWeight } from '../utils/weight'
import { startRun, thisWeek } from './ahead'
import { changeWeek, keepChange } from './different'
import { day, deepFreeze, done, exercise, kg, kgGear, lbGear, lift, MONDAY, program, programDay, sets, times, workout } from './fixtures'
import type { Ahead, Gear, Program, Trained, Week } from './types'

const bench = exercise(1, 'chest')
const row = exercise(2, 'middle-back')
const dip = exercise(3, 'triceps', 'body-only', { tracking_type: 'reps' })
const plank = exercise(4, 'abdominals', 'body-only', { tracking_type: 'time' })

const ahead = (p: Program, weeks: 6 | 8 = 6): Ahead => ({ v: 1, run: startRun(p, MONDAY, { weeks }), change: null })
const see = (p: Program, a: Ahead, history: Trained[], today: string, gear: Gear = kgGear): Week =>
  thisWeek(deepFreeze(p), deepFreeze(a), deepFreeze(history), gear, today)
/** "3x9 @ 62.5", "2x35s": each lift of the week's first day, in the person's unit. */
const lines = (w: Week, gear: Gear = kgGear) => w.days[0].exercises.map((l) => {
  const s = l.sets[0]
  const load = s.target_weight ? ` @ ${Math.round(displayWeight(s.target_weight, gear.weight_unit) * 100) / 100}` : ''
  return s.target_duration ? `${l.sets.length}x${s.target_duration}s${load}` : `${l.sets.length}x${s.target_reps}${load}`
})

const oneLift = (weight = kg(60)) => program([programDay(1, [lift(bench, sets(3, 8, weight))])])
const benched = (week: number, reps: number, weight = kg(60), count = 3, weekday = 0) =>
  workout(day(week, weekday), [done(1, ...times(count, reps, weight))])

describe('first week, no history', () => {
  it('asks the plan’s own targets and returns its very days', () => {
    const p = oneLift()
    const w = see(p, ahead(p), [], MONDAY)
    expect([w.n, w.kind, lines(w)]).toEqual([1, 'normal', ['3x8 @ 60']])
    expect(w.days).toBe(p.days)
  })

  it('forecasts no weight for a starter plan until the first workout', () => {
    const p = oneLift(0)
    expect(see(p, ahead(p), [], MONDAY).days).toBe(p.days)
    expect(lines(see(p, ahead(p), [benched(0, 8, kg(40))], day(1)))).toEqual(['3x9 @ 40'])
  })
})

describe('time away', () => {
  const p = oneLift()
  const two = [benched(0, 8), benched(1, 9)]

  it('does not count a missed week: the run waits', () => {
    const w = see(p, ahead(p), two, day(2, 6))
    expect([w.n, w.kind, lines(w)]).toEqual([3, 'normal', ['3x10 @ 60']])
    // A day later it is two weeks since the last workout, still the same week of the run.
    expect(see(p, ahead(p), two, day(3))).toMatchObject({ n: 3, kind: 'back' })
  })

  it('gives the same weight and half the sets after three weeks off', () => {
    const w = see(p, ahead(p), two, day(4, 1))
    expect([w.kind, w.away, lines(w)]).toEqual(['back', 22, ['2x8 @ 60']])
  })

  it('asks the same again after fewer sets, and follows a lighter week down', () => {
    const short = see(p, ahead(p), [...two, benched(2, 8, kg(60), 2)], day(3))
    expect([lines(short), short.lower]).toEqual([['3x10 @ 60'], []])
    expect(lines(see(oneLift(kg(45)), ahead(p), [...two, benched(2, 8, kg(45))], day(3)))).toEqual(['3x9 @ 45'])
  })
})

describe('lifts without a bar weight', () => {
  const p = program([programDay(1, [lift(dip, sets(3, 8, 0)), lift(plank, sets(3, 0, 0, { target_duration: 30 }))])])
  const did = (week: number, reps: number, seconds: number) => workout(day(week), [
    done(3, ...times(3, reps, 0)),
    { ...done(4), sets: [1, 2, 3].map((n) => ({ set_number: n, reps: 0, weight: 0, duration: seconds })) },
  ])

  it('adds a repetition and five seconds', () => {
    expect(lines(see(p, ahead(p), [did(0, 8, 30)], day(1)))).toEqual(['3x9', '3x35s'])
  })

  it('stops at r + 5 repetitions and 60 seconds', () => {
    expect(lines(see(p, ahead(p), [did(0, 13, 60)], day(1)))).toEqual(['3x13', '3x60s'])
    expect(lines(see(p, ahead(p), [did(0, 8, 75)], day(1)))).toEqual(['3x9', '3x75s'])
  })

  it('halves the sets in the easier week, at the run’s repetitions and seconds', () => {
    const history = [0, 1, 2, 3, 4].map((w) => did(w, 8 + w, 30 + 5 * w))
    expect(lines(see(p, ahead(p), history, day(5)))).toEqual(['2x8', '2x30s'])
  })
})

describe('supersets', () => {
  const p = program([programDay(1, [
    lift(bench, sets(3, 8, kg(60)), { superset_group: 1 }),
    lift(row, sets(3, 8, kg(50)), { superset_group: 1 }),
  ])])

  it('keep their link through a week and an easier week', () => {
    const history = [0, 1, 2, 3, 4].map((w) => benched(w, 8))
    for (const today of [day(1), day(5)]) {
      expect(see(p, ahead(p), history, today).days[0].exercises.map((e) => e.superset_group)).toEqual([1, 1])
    }
  })
})

describe('an exercise swapped mid-plan', () => {
  it('starts the new one from its own target, not the old one’s history', () => {
    const before = oneLift()
    const a = ahead(before)
    const incline = exercise(9, 'chest')
    const after = program([programDay(1, [{ ...before.days[0].exercises[0], exercise_id: 9, exercise: incline, sets: sets(3, 10, kg(40)) }])])
    const w = see(after, a, [benched(0, 8), benched(1, 9)], day(2))
    expect(lines(w)).toEqual(['3x10 @ 40'])
    expect(w.days).toBe(after.days)
  })
})

describe('kilograms and pounds', () => {
  it('steps on the unit’s own plates', () => {
    const p = oneLift(135)
    const history = [benched(0, 10, 135)]
    // Ten repetitions is r + 2 at once: the next weight.
    expect(lines(see(p, ahead(p), history, day(1), lbGear), lbGear)).toEqual(['3x8 @ 140'])
    const up = [benched(0, 8, 135), benched(1, 9, 135), benched(2, 10, 135)]
    expect(lines(see(p, ahead(p), up, day(3), lbGear), lbGear)).toEqual(['3x8 @ 140'])
    expect(lines(see(p, ahead(p), up, day(3), kgGear), kgGear)).toEqual(['3x8 @ 62.5'])
  })

  it('leaves a ramp’s lighter sets as written', () => {
    const p = program([programDay(1, [lift(bench, [...sets(1, 8, kg(40)), ...sets(1, 8, kg(50)), ...sets(1, 8, kg(60))])])])
    const history = [workout(day(0), [done(1, [8, kg(40)], [8, kg(50)], [10, kg(60)])])]
    expect(see(p, ahead(p), history, day(1)).days[0].exercises[0].sets.map((s) => displayWeight(s.target_weight, 'kg'))).toEqual([40, 50, 62.5])
  })

  it('writes a comma only where a person reads it', async () => {
    const p = oneLift()
    const stored = see(p, ahead(p), [benched(0, 8), benched(1, 9), benched(2, 10)], day(3)).days[0].exercises[0].sets[0].target_weight
    expect(typeof stored).toBe('number')
    await i18n.changeLanguage('es')
    expect(formatNumber(displayWeight(stored, 'kg'))).toBe('62,5')
    await i18n.changeLanguage('en')
    expect(formatNumber(displayWeight(stored, 'kg'))).toBe('62.5')
  })
})

describe('two days a week or six', () => {
  const heavy = lift(bench, sets(3, 5, kg(80)), { id: 201 })
  const light = lift(bench, sets(3, 10, kg(60)), { id: 202 })
  const p = program([programDay(1, [heavy]), programDay(2, [light])])
  const on = (week: number, weekday: number, dayId: number, reps: number, weight: number) =>
    workout(day(week, weekday), [done(1, ...times(3, reps, weight))], { program_day_id: dayId })

  it.each([2, 6])('counts weeks, not workouts, at %i a week', (perWeek) => {
    const history = [0, 1].flatMap((w) => Array.from({ length: perWeek }, (_, i) => on(w, i, 1, 5, kg(80))))
    expect(see(p, ahead(p, 8), history, day(2)).n).toBe(3)
  })

  it('keeps a lift on two days apart by the day it was done', () => {
    const w = see(p, ahead(p), [on(0, 0, 1, 5, kg(80)), on(0, 3, 2, 12, kg(60))], day(1))
    expect(w.days.map((d) => [d.exercises[0].sets[0].target_reps, displayWeight(d.exercises[0].sets[0].target_weight, 'kg')]))
      .toEqual([[6, 80], [10, 62.5]])
  })
})

describe('a week that is different during a run', () => {
  const p = program([
    programDay(1, [lift(bench, sets(3, 8, kg(60)))]),
    programDay(2, [lift(row, sets(3, 8, kg(50)))]),
  ])
  const a = ahead(p)
  const history = [benched(0, 8)]

  it('agrees to the week as shown and keeps it, whatever is done in it', () => {
    const shown = see(p, a, history, day(1))
    const wish = { days: 1 }
    const change = keepChange(changeWeek({ ...p, days: shown.days }, wish, history, [], day(1), roles), wish, day(1))
    const [merged] = see(p, { ...a, change }, [...history, benched(1, 12, kg(70))], day(1, 1)).days
    expect(merged.exercises.map((e) => [e.sets[0].target_reps, displayWeight(e.sets[0].target_weight, 'kg'), e.sets[0].id]))
      .toEqual([[9, 60, p.days[0].exercises[0].sets[0].id], [8, 50, p.days[1].exercises[0].sets[0].id]])
    // Undone, the week is worked out from the history again.
    expect(lines(see(p, a, history, day(1, 1)))).toEqual(['3x9 @ 60'])
  })
})
