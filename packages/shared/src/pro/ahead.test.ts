import { displayToLbs, displayWeight, lbsToDisplay } from '../utils/weight'
import stepCases from './cases/steps.json'
import { forecast, offersToRead, startRun, thisWeek } from './ahead'
import { bigStep, stepDown, stepUp } from './step'
import { day, deepFreeze, done, exercise, kg, kgGear, lift, lbGear, MONDAY, program, programDay, sets, times, workout } from './fixtures'
import type { Ahead, Trained, Week } from './types'

const bench = exercise(1, 'chest')
const plan = (weight = 60) => program([programDay(1, [lift(bench, sets(3, 8, kg(weight)))])])
const run = (p = plan()): Ahead => ({ v: 1, run: startRun(p, MONDAY, { weeks: 6 }), change: null })
const first = (w: Week) => w.days[0].exercises[0].sets
const asked = (history: Trained[], today: string, p = plan()) => {
  const s = first(thisWeek(deepFreeze(p), deepFreeze(run(p)), deepFreeze(history), kgGear, today))
  return { sets: s.length, reps: s[0].target_reps, kg: displayWeight(s[0].target_weight, 'kg') }
}
const bencher = (week: number, reps: number, weight = 60, count = 3) => workout(day(week), [done(1, ...times(count, reps, kg(weight)))])

describe('the step up', () => {
  it.each(stepCases.cases)('$name', (c) => {
    const gear = c.unit === 'kg' ? kgGear : lbGear
    const from = displayToLbs(c.from, c.unit)
    expect(displayWeight(stepUp(from, c.equipment, gear), c.unit)).toBe(c.to)
    expect(bigStep(from, c.equipment, gear)).toBe(c.big)
  })

  it('uses the person’s own plates', () => {
    const gear = { weight_unit: 'kg' as const, plates_kg: { bar: 15, sizes: [20, 10, 5, 2.5] } }
    expect(lbsToDisplay(stepUp(kg(65), 'barbell', gear), 'kg')).toBeCloseTo(70)
  })

  it('brings a weight logged in the other unit onto the plates', () => {
    expect(lbsToDisplay(stepUp(135, 'barbell', kgGear), 'kg')).toBeCloseTo(62.5)
  })

  it('has no step below an empty bar', () => {
    expect(stepDown(kg(20), 'barbell', kgGear)).toBeNull()
    expect(displayWeight(stepDown(kg(60), 'barbell', kgGear)!, 'kg')).toBe(57.5)
  })
})

describe('the weeks ahead', () => {
  it('asks one repetition more after all sets were done', () => {
    expect(asked([bencher(0, 8)], day(1))).toEqual({ sets: 3, reps: 9, kg: 60 })
  })

  it('goes up in weight at r + 2 and back to r', () => {
    expect(asked([bencher(0, 8), bencher(1, 9), bencher(2, 10)], day(3))).toEqual({ sets: 3, reps: 8, kg: 62.5 })
  })

  it('asks the same again when a set was missed', () => {
    expect(asked([bencher(0, 8), bencher(1, 9, 60, 2)], day(2))).toEqual({ sets: 3, reps: 9, kg: 60 })
    expect(asked([bencher(0, 7)], day(1))).toEqual({ sets: 3, reps: 8, kg: 60 })
  })

  it('starts from what was really lifted', () => {
    expect(asked([bencher(0, 8), bencher(1, 8, 70)], day(2), plan(70))).toEqual({ sets: 3, reps: 9, kg: 70 })
  })

  it('offers a step less after three misses, and only offers it', () => {
    const history = [bencher(0, 8), bencher(1, 6), bencher(2, 6), bencher(3, 6)]
    const week = thisWeek(plan(), run(), history, kgGear, day(4))
    expect(displayWeight(first(week)[0].target_weight, 'kg')).toBe(60)
    expect(week.lower.map((l) => displayWeight(l.weight, 'kg'))).toEqual([57.5])
  })

  it('adds repetitions to r + 5 before a step that is more than a tenth', () => {
    const curl = exercise(2, 'biceps', 'dumbbell')
    const p = program([programDay(1, [lift(curl, sets(2, 8, kg(10)))])])
    const curls = (week: number, reps: number) => workout(day(week), [done(2, ...times(2, reps, kg(10)))])
    expect(asked([curls(0, 10)], day(1), p)).toMatchObject({ reps: 11, kg: 10 })
    expect(asked([curls(0, 13)], day(1), p)).toMatchObject({ reps: 8, kg: 12.5 })
  })

  it('forecasts six weeks with the easier one last', () => {
    const weeks = forecast(plan(), run(), [bencher(0, 8)], kgGear, day(1))
    expect(weeks.map((w) => [w.n, w.kind, w.forecast])).toEqual([
      [2, 'normal', false], [3, 'normal', true], [4, 'normal', true], [5, 'normal', true], [6, 'easier', true],
    ])
    expect(weeks.map((w) => [first(w).length, first(w)[0].target_reps, displayWeight(first(w)[0].target_weight, 'kg')])).toEqual([
      [3, 9, 60], [3, 10, 60], [3, 8, 62.5], [3, 9, 62.5], [2, 8, 62.5],
    ])
  })
})

describe('the easier week', () => {
  const five = [bencher(0, 8), bencher(1, 9), bencher(2, 10), bencher(3, 8, 62.5), bencher(4, 9, 62.5)]

  it('keeps the weight really lifted and halves the sets, rounded up', () => {
    expect(asked(five, day(5), plan(62.5))).toEqual({ sets: 2, reps: 8, kg: 62.5 })
    expect(thisWeek(plan(62.5), run(), five, kgGear, day(5)).kind).toBe('easier')
  })

  it('stays for the whole week once it has begun', () => {
    const history = [...five, workout(day(5), [done(1, ...times(2, 8, kg(62.5)))])]
    expect(thisWeek(plan(), run(), history, kgGear, day(5, 3))).toMatchObject({ kind: 'easier', n: 6 })
    expect(thisWeek(plan(), run(), history, kgGear, day(6))).toMatchObject({ kind: 'over' })
  })

  it('is called off after ten days away', () => {
    expect(thisWeek(plan(), run(), five, kgGear, day(5, 3)).kind).toBe('normal')
  })

  it('can be turned off', () => {
    const p = plan()
    const ahead: Ahead = { v: 1, run: startRun(p, MONDAY, { weeks: 6, easier: false }), change: null }
    expect(thisWeek(p, ahead, five, kgGear, day(5)).kind).toBe('normal')
  })
})

describe('after a break', () => {
  const before = [bencher(0, 8), bencher(1, 9)]
  const on = (away: number) => thisWeek(plan(), run(), before, kgGear, after(away))
  const after = (away: number) => day(1, away)
  const row = (w: Week) => [w.kind, first(w).length, first(w)[0].target_reps, displayWeight(first(w)[0].target_weight, 'kg')]

  it.each([
    [13, ['normal', 3, 10, 60]],
    [14, ['back', 2, 8, 60]],
    [27, ['back', 2, 8, 60]],
    [28, ['back', 2, 8, 55]],
    [69, ['back', 2, 8, 55]],
    [70, ['back', 2, 8, 47.5]],
  ])('%i days away', (away, expected) => {
    expect(row(on(away as number))).toEqual(expected)
  })

  it('takes five percent off in the second week after four weeks, then goes on', () => {
    const back = [...before, workout(day(1, 35), [done(1, ...times(2, 8, kg(55)))])]
    const at = (n: number) => row(thisWeek(plan(), run(), back, kgGear, day(1, 35 + n)))
    expect(at(3)).toEqual(['back', 2, 8, 55])
    expect(at(7)).toEqual(['back', 3, 8, 57.5])
    const again = [...back, workout(day(1, 42), [done(1, ...times(3, 8, kg(57.5)))])]
    expect(row(thisWeek(plan(), run(), again, kgGear, day(1, 50)))).toEqual(['normal', 3, 10, 60])
  })

  it('goes on from what was lifted after ten weeks away', () => {
    const back = [...before, workout(day(12), [done(1, ...times(3, 8, kg(47.5)))])]
    expect(row(thisWeek(plan(), run(), back, kgGear, day(13)))).toEqual(['normal', 3, 9, 47.5])
  })
})

describe('the free suggestions beside a run', () => {
  it('takes only offers done with at least the run’s repetitions', () => {
    const p = plan()
    const d = programDay(1, [lift(bench, [
      ...sets(1, 8, 100, { suggested_reps: 8, suggested_weight: 105 }),
      ...sets(1, 8, 100, { suggested_reps: 1, suggested_weight: 140 }),
    ])])
    expect(offersToRead(d, startRun(p, MONDAY, { weeks: 6 }))).toEqual([d.exercises[0].sets[0].id])
    expect(offersToRead(d, null)).toEqual([])
  })
})
