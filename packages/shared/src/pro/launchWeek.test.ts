// The changed week over real weeks: a round of the plan ends on any day, somebody asks on a Sunday
// night, asks twice, comes back after half a year. Each case failed or could not be asked before.
import roles from '../utils/starterPlans.json'
import { addDays, daysBetween } from '../utils/dateUtils'
import { easeSteps } from './comeback'
import { day, done, exercise, kg, kgGear, lbGear, lift, MONDAY, program, programDay, realCatalog, sets, times, workout } from './fixtures'
import { liftKey, type Change, type Gear, type Program, type ProgramExercise, type Trained, type Wish } from './types'
import { activeChange, agreed, changeEnds, dated, heldBack, keptWeek, leftThisWeek, mostFewer, previewWeek, undone, type PlanAsk } from './week'

const have = realCatalog()
const squat = exercise(1, 'quadriceps', 'barbell', { name: 'Barbell Squat' })
const bench = exercise(2, 'chest', 'barbell', { name: 'Barbell Bench Press - Medium Grip' })
const row = exercise(3, 'middle-back', 'barbell', { name: 'Bent Over Barbell Row' })
const l = (e: typeof squat, id: number, weight = 100): ProgramExercise => ({ ...lift(e, sets(4, 8, kg(weight))), id })
const plan = (extra: Partial<Program> = {}) => program([
  programDay(1, [l(squat, 11), l(bench, 12)]),
  programDay(2, [l(row, 13)]),
  programDay(3, [l(squat, 14), l(bench, 15)]),
  programDay(4, [l(row, 16)]),
], extra)
const one = (extra: Partial<Program> = {}) => program([programDay(1, [l(squat, 11), l(bench, 12), l(row, 13)])], extra)

const at = (on: string, dayId = 1, weight = 100): Trained => workout(on, [
  done(1, ...times(4, 8, kg(weight))), done(2, ...times(4, 8, kg(weight))), done(3, ...times(4, 8, kg(weight))),
], { program_day_id: dayId })
const ask = (wish: Wish, today: string, extra: Partial<PlanAsk> = {}) => previewWeek({
  program: plan(), wish, history: [at(addDays(today, -7))], have, gear: kgGear, today, roles, experience: 'some', perWeek: 4, ...extra,
})
const SUNDAY = day(0, 6)
const agree = (held: Change[], wish: Wish, today: string, extra: Partial<PlanAsk> = {}) =>
  agreed(held, ask(wish, today, { held, ...extra }), today, `${today}T09:00:00.000Z`)
const reads = (changes: Change[], today: string, p = plan(), trained: number[] = [], days: string[] = []) =>
  keptWeek(p, dated(changes, days, today, p), new Set(trained), kgGear, today)
const heaviest = (p: Program) => Math.max(...p.days.flatMap((d) => d.exercises).flatMap((x) => x.sets).map((s) => s.target_weight))
const setCount = (p: Program) => p.days.flatMap((d) => d.exercises).reduce((n, x) => n + x.sets.length, 0)

describe('a round is not a week', () => {
  it('holds less time for every workout of the week, not only for what the round has left', () => {
    const p = plan({ current_day_index: 3, done_day_ids: [1, 2, 3] })
    expect(ask({ minutes: 15 }, MONDAY, { program: p }).days.map((d) => d.id)).toEqual([4, 1, 2, 3])
  })

  it('puts days of two rounds together, in the order they come', () => {
    const p = plan({ current_day_index: 3, done_day_ids: [1, 2, 3] })
    expect(ask({ days: 2 }, MONDAY, { program: p }).days.map((d) => d.covers)).toEqual([['4', '1'], ['2', '3']])
  })

  it('counts what was trained this week, and asks for no more than the week had left', () => {
    const wed = day(0, 2)
    const history = [at(day(0, 0)), at(day(0, 1), 2)]
    const week = ask({ days: 1 }, wed, { history, program: plan({ current_day_index: 2, done_day_ids: [1, 2] }) })
    expect([week.left, week.days.map((d) => d.covers)]).toEqual([2, [['3', '4']]])
    expect(leftThisWeek({ program: plan(), trained: [0, 1, 2, 3].map((n) => day(0, n)), perWeek: 4, today: day(0, 4) })).toBe(0)
  })

  it('covers three days of a four-day plan for somebody who trains three times', () => {
    expect(ask({ days: 1 }, MONDAY, { perWeek: 3 }).days.map((d) => d.covers)).toEqual([['1', '2', '3']])
  })

  it('lists what is left from the day that is due', () => {
    const p = plan({ current_day_index: 2, done_day_ids: [1, 2] })
    expect(reads(agree([], { minutes: 20 }, MONDAY, { program: p }), MONDAY, p)!.left.map((d) => d.id)).toEqual([3, 4, 1, 2])
  })

  it('goes on holding for a plan of one day after the first workout', () => {
    const changes = agree([], { minutes: 20 }, MONDAY, { program: one(), perWeek: 3 })
    const again = reads(changes, day(0, 2), one(), [1])!
    expect(setCount(again.program)).toBeLessThan(setCount(one()))
  })
})

describe('when a change holds', () => {
  it('to Sunday, and on a Sunday for the week to come', () => {
    expect([0, 3, 5].map((n) => changeEnds(day(0, n)))).toEqual([SUNDAY, SUNDAY, SUNDAY])
    expect(changeEnds(SUNDAY)).toBe(day(1, 6))
    const changes = agree([], { minutes: 20 }, SUNDAY)
    expect(activeChange(changes, day(1, 3))).not.toBeNull()
    expect(activeChange(changes, day(2))).toBeNull()
    expect(changes[0].counted).toBe(day(1))
  })

  it('and the week after reads the plan, also over New Year', () => {
    const changes = agree([], { days: 2 }, '2026-12-30')
    expect(activeChange(changes, '2027-01-03')).not.toBeNull()
    expect(reads(changes, '2027-01-04')).toBeNull()
  })

  it('is the same day wherever the person is: a day later or earlier changes only that', () => {
    const changes = agree([], { days: 2 }, day(0, 2))
    expect(activeChange(changes, day(0, 3))).not.toBeNull()
    expect(activeChange(changes, day(0, 1))).toBeNull()
  })

  it('leaves a day between the workouts it offers', () => {
    expect(mostFewer(4, MONDAY)).toBe(3)
    expect(mostFewer(4, day(0, 4))).toBe(2)
    expect(mostFewer(4, day(0, 5))).toBe(1)
  })
})

describe('two changes in one week', () => {
  it('adds the second to the first', () => {
    const two = agree([], { days: 2 }, MONDAY)
    const week = ask({ minutes: 20 }, day(0, 1), { held: two })
    expect(week.wish).toEqual({ days: 2, minutes: 20 })
    expect(week.days.filter((d) => d.once)).toHaveLength(2)
  })

  it('takes the later word on the same thing', () => {
    const first = agree([], { minutes: 20 }, MONDAY)
    expect(ask({ minutes: 60 }, day(0, 1), { held: first }).wish).toEqual({ minutes: 60 })
  })

  it('does not ask again for a merged workout that is done', () => {
    const two = agree([], { days: 2 }, MONDAY)
    const p = plan({ current_day_index: 2, done_day_ids: [1, 2] })
    const week = ask({ minutes: 20 }, day(0, 2), { held: two, done: new Set([2]), program: p, history: [at(MONDAY, 2)] })
    expect(week.wish.days).toBe(1)
    expect(week.days.filter((d) => d.once).map((d) => d.covers)).toEqual([['3', '4', '1']])
  })

  it('ends the first, and Undo gives the plan back', () => {
    const both = agree(agree([], { days: 2 }, MONDAY), { minutes: 20 }, day(0, 1))
    expect(both.filter((c) => !c.ended)).toHaveLength(1)
    expect(reads(undone(both, day(0, 1)), day(0, 1))).toBeNull()
    expect(undone(both, day(0, 1))).toHaveLength(2)
  })
})

describe('the weeks back after a break', () => {
  const away = (days: number, today = MONDAY) => [at(addDays(today, -days), 1), at(addDays(today, -days - 2), 2), at(addDays(today, -days - 4), 3), at(addDays(today, -days - 6), 4)]
  /** The heaviest weight and the number of sets of every week until the plan is back. */
  const weeks = (days: number, today = MONDAY, gear: Gear = kgGear) => {
    const changes = agreed([], ask({}, today, { history: away(days, today), gear }), today, `${today}T09:00:00.000Z`)
    const out: { weight: number; sets: number }[] = []
    for (let on = today; ; on = addDays(on, 7)) {
      const trained = Array.from({ length: 80 }, (_, i) => addDays(today, i)).filter((_, i) => i % 7 < 2)
      const week = keptWeek(plan(), heldBack(plan(), dated(changes, trained, on, plan()), trained.map((d) => at(d)), gear), new Set(), gear, on)
      out.push({ weight: heaviest(week?.program ?? plan()), sets: setCount(week?.program ?? plan()) })
      if (!week) return out
    }
  }

  it('never jumps: a sixth and one step of the gear at most, and the sets never go down again', () => {
    for (const gear of [kgGear, lbGear]) {
      for (const days of [14, 21, 30, 56, 70, 120, 182, 364]) {
        const all = weeks(days, MONDAY, gear)
        expect(all[all.length - 1]).toEqual({ weight: kg(100), sets: setCount(plan()) })
        all.slice(1).forEach((w, i) => {
          expect(w.weight).toBeLessThanOrEqual(all[i].weight * 1.17 + 5.6)
          expect(w.weight).toBeGreaterThanOrEqual(all[i].weight)
          expect(w.sets).toBeGreaterThanOrEqual(all[i].sets)
        })
      }
    }
  })

  it('does nothing after one week away, and takes longer after longer', () => {
    expect(ask({}, MONDAY, { history: away(7) }).back).toBeNull()
    expect([21, 56, 90, 182].map((n) => weeks(n).length - 1)).toEqual([1, 2, 4, 4])
    expect(weeks(182)[0].weight).toBeLessThan(weeks(56)[0].weight)
  })

  it('gives a real first week to somebody who comes back on a Friday', () => {
    const friday = day(0, 4)
    const changes = agreed([], ask({}, friday, { history: away(56, friday) }), friday, `${friday}T09:00:00.000Z`)
    const wed = reads(changes, day(1, 2), plan(), [], [friday])!
    expect(setCount(wed.program)).toBeLessThan(setCount(plan()))
  })

  it('keeps the weeks back when the first of them is changed again', () => {
    const first = agreed([], ask({}, MONDAY, { history: away(90) }), MONDAY, `${MONDAY}T09:00:00.000Z`)
    const second = agree(first, { minutes: 20 }, day(0, 1), { history: away(90) })
    expect(heaviest(reads(second, day(0, 1))!.program)).toBeLessThanOrEqual(kg(80))
    const trained = [MONDAY, day(0, 1)]
    expect(heaviest(reads(second, day(1, 1), plan(), [], trained)!.program)).toBeCloseTo(kg(80), 0)
    expect(second.filter((c) => !c.ended)).toHaveLength(4)
  })

  it('goes by the weight from before the break, not by the light one since', () => {
    const history = [...away(56, MONDAY), at(MONDAY, 1, 90)]
    const week = ask({}, day(0, 1), { history })
    expect(week.back).toMatchObject({ away: 56, week: 0 })
    expect(heaviest(week.program)).toBeGreaterThanOrEqual(kg(90))
  })

  it('counts as one of the free weeks, however long the way back is', () => {
    const changes = agreed([], ask({}, MONDAY, { history: away(182) }), MONDAY, 'x')
    expect(new Set(changes.map((c) => c.counted))).toEqual(new Set([MONDAY]))
  })

  it('is over at once on Undo', () => {
    const changes = agreed([], ask({}, MONDAY, { history: away(182) }), MONDAY, 'x')
    const after = undone(changes, day(0, 2))
    for (let n = 2; n < 30; n++) expect(activeChange(after, addDays(MONDAY, n))).toBeNull()
  })
})

describe('any plan, any wish, any day', () => {
  const wishes: Wish[] = [{ days: 1 }, { days: 2 }, { minutes: 30 }, { place: ['dumbbell'] }, { place: [] }, {}, { days: 2, minutes: 30 }]
  it('gives no lift more sets than the plan, no lift twice in a workout, and nothing above the plan', () => {
    for (const p of [plan(), one(), plan({ current_day_index: 2, done_day_ids: [1, 2] })]) {
      for (const away of [2, 21, 100, 400]) {
        for (let n = 0; n < 7; n++) {
          const today = day(0, n)
          for (const wish of wishes) {
            const week = ask(wish, today, { program: p, history: [at(addDays(today, -away))] })
            const planned = new Map(p.days.flatMap((d) => d.exercises).map((x) => [liftKey(x), x]))
            for (const c of week.changes) {
              expect(c.from <= c.to && daysBetween(c.from, c.to) < 8).toBe(true)
              for (const d of c.days) {
                expect(new Set(d.exercises.map((x) => x.exercise_id)).size).toBe(d.exercises.length)
                for (const x of d.exercises) {
                  const was = planned.get(x.standsFor ?? liftKey(x))!
                  expect(x.sets.length).toBeLessThanOrEqual(was.sets.length)
                  for (const s of x.sets) expect(s.target_weight).toBeLessThanOrEqual(was.sets[0].target_weight)
                }
              }
            }
          }
        }
      }
    }
  })
})

it('has a week back for every break of two weeks or more, and none for less', () => {
  expect([13, 14, 27, 28, 69, 70, 181, 182].map((n) => easeSteps(n).length)).toEqual([0, 1, 1, 2, 2, 4, 4, 4])
})
