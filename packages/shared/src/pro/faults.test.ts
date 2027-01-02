// Every fault the launch review of "Change this week" found, as the case that showed it. What is
// asserted is what a coach would call a bad week, not how the rules avoid it.
import roles from '../utils/starterPlans.json'
import { planSeconds } from '../utils/planMinutes'
import { changeWeek, groupOfLift, keepChange, type Wish } from './different'
import { day, done, exercise, kg, kgGear, lift, MONDAY, program, programDay, realCatalog, sets, times, workout } from './fixtures'
import { RACK } from './gear'
import type { Change, Program, ProgramDay, ProgramExercise, Trained } from './types'
import { keptWeek, weekBase } from './week'

const have = realCatalog()
const real = (name: string) => {
  const found = have.find((e) => e.name === name)
  if (!found) throw new Error(`no ${name} in the list`)
  return found
}
let row = 5000
const l = (name: string, n: number, reps: number, weight = 40, extra: Partial<ProgramExercise> = {}): ProgramExercise =>
  lift(real(name), sets(n, reps, kg(weight)), { id: row++, ...extra })
const change = (p: Program, wish: Wish, experience = 'some') => changeWeek(p, wish, [], have, MONDAY, roles, experience)
const names = (d: { exercises: ProgramExercise[] }) => d.exercises.map((x) => x.exercise.name)
const keep = (p: Program, wish: Wish): Change => keepChange(change(p, wish), wish, MONDAY)
const shown = (p: Program, c: Change) => keptWeek(p, [c], new Set(), kgGear, MONDAY)!

const upperLower = () => program([
  programDay(1, [l('Barbell Bench Press - Medium Grip', 4, 5, 80), l('Bent Over Barbell Row', 4, 5, 70), l('Standing Military Press', 3, 8), l('Triceps Pushdown', 3, 10)]),
  programDay(2, [l('Barbell Squat', 4, 5, 100), l('Romanian Deadlift', 3, 8, 80), l('Dumbbell Lunges', 3, 10, 20), l('Plank', 3, 0, 0)]),
  programDay(3, [l('V-Bar Pulldown', 4, 5), l('Incline Dumbbell Press', 4, 5, 24), l('Seated Cable Rows', 3, 8), l('Side Lateral Raise', 3, 10, 8)]),
  programDay(4, [l('Barbell Deadlift', 3, 5, 120), l('Leg Press', 4, 5, 150), l('Barbell Hip Thrust', 3, 10, 80), l('Leg Extensions', 3, 10)]),
])

describe('another place', () => {
  it('puts no overhead press in the place of a rear delt lift, on the day after pressing', () => {
    const [d] = change(program([programDay(1, [l('Face Pull', 3, 12), l('Bent Over Two-Dumbbell Row', 4, 8, 24)])]), { place: ['dumbbell'] })
    expect(d.exercises.every((x) => groupOfLift(x) === 'pull')).toBe(true)
  })

  it('asks no fives of a lift whose weight nobody knows yet', () => {
    const [d] = change(program([programDay(1, [l('Incline Dumbbell Press', 4, 5, 24)])]), { place: ['dumbbell'] })
    expect(d.exercises[0].sets.every((s) => s.target_weight === 0 && s.target_reps >= 10)).toBe(true)
  })

  it('keeps no squat and no bench press where there is a bar and no rack', () => {
    const p = upperLower()
    const at = (place: string[]) => change(p, { place }).flatMap(names)
    expect(at(['barbell', 'bench'])).not.toEqual(expect.arrayContaining(['Barbell Squat']))
    expect(at(['barbell', 'bench'])).not.toEqual(expect.arrayContaining(['Barbell Bench Press - Medium Grip']))
    expect(at(['barbell', 'bench'])).toEqual(expect.arrayContaining(['Barbell Deadlift', 'Bent Over Barbell Row']))
    expect(at(['barbell', 'bench', RACK])).toEqual(expect.arrayContaining(['Barbell Squat', 'Barbell Bench Press - Medium Grip']))
  })
})

describe('less time', () => {
  it('takes one set at a time, the main lift last, and no more than it has to', () => {
    const p = program([programDay(1, [l('Barbell Bench Press - Medium Grip', 4, 8, 80), l('Standing Military Press', 4, 8), l('Bent Over Barbell Row', 4, 8)])])
    const full = planSeconds(p.days[0].exercises)
    const [d] = change(p, { minutes: (full + 300 - 60) / 60 })
    expect(d.exercises.map((x) => x.sets.length)).toEqual([4, 4, 3])
  })

  it('shortens a superset as one, so that no round is half done', () => {
    const pair = { superset_group: 1 }
    const p = program([programDay(1, [l('Barbell Squat', 4, 8, 80), l('Barbell Bench Press - Medium Grip', 4, 8, 60, pair), l('Bent Over Barbell Row', 4, 8, 60, pair)])])
    for (let minutes = 12; minutes < 45; minutes++) {
      const together = change(p, { minutes })[0].exercises.filter((x) => x.superset_group != null)
      expect(new Set(together.map((x) => x.sets.length)).size).toBeLessThan(2)
    }
  })

  it('knows that ten kilometres are not a set of forty seconds', () => {
    const run = exercise(9001, 'quadriceps', 'body-only', { name: 'Run', tracking_type: 'distance_time' })
    const p = program([programDay(1, [lift(run, [{ id: 1, set_number: 1, target_reps: 0, target_weight: 0, target_distance: 10000 }]), l('Barbell Squat', 3, 8)])])
    const [d] = change(p, { minutes: 30 })
    expect(d.met && (d.exercises.some((x) => x.exercise_id === 9001))).toBe(false)
  })
})

describe('fewer days', () => {
  const heavyHinges = ['Romanian Deadlift', 'Barbell Deadlift']

  it('puts no two heavy hinges into one workout while something else waits', () => {
    for (const days of [2, 3]) {
      for (const d of change(upperLower(), { days })) expect(names(d).filter((n) => heavyHinges.includes(n)).length).toBeLessThan(2)
    }
  })

  it('keeps the first lift of every day it covers', () => {
    const p = upperLower()
    for (const days of [2, 3]) {
      expect(change(p, { days }).flatMap(names)).toEqual(expect.arrayContaining(p.days.map((d) => d.exercises[0].exercise.name)))
    }
  })

  it('leaves no heavy lift for after the small ones', () => {
    for (const days of [1, 2, 3]) {
      for (const d of change(upperLower(), { days })) {
        const at = names(d).findIndex((n) => ['Barbell Deadlift', 'Barbell Squat'].includes(n))
        if (at >= 0) expect(at).toBe(0)
      }
    }
  })
})

describe('after a break', () => {
  const ago = (days: number, exercises: Trained['exercises'], extra = {}) =>
    workout(new Date(Date.parse(MONDAY) - days * 864e5).toISOString().slice(0, 10), exercises, extra)

  it('asks fewer pull-ups, shorter holds and shorter runs too, not only less weight', () => {
    const run = exercise(9001, 'quadriceps', 'body-only', { name: 'Run', tracking_type: 'distance_time' })
    const p = program([programDay(1, [
      lift(real('Pullups'), sets(4, 8, 0), { id: 1 }),
      lift(real('Plank'), sets(3, 0, 0, { target_duration: 60 }), { id: 2 }),
      lift(run, [{ id: 7, set_number: 1, target_reps: 0, target_weight: 0, target_distance: 10000, target_duration: 3600 }], { id: 3 }),
    ])])
    const [pull, plank, ran] = weekBase(p, [ago(182, [done(real('Pullups').id, ...times(4, 8, 0))])], kgGear, MONDAY).program.days[0].exercises
    expect(pull.sets[0].target_reps).toBeLessThan(8)
    expect(plank.sets[0].target_duration).toBeLessThan(60)
    expect(ran.sets[0].target_distance).toBeLessThanOrEqual(5000)
    expect(ran.sets[0].target_duration).toBeLessThanOrEqual(1800)
  })

  it('goes by the plan and not by the small dumbbells of a week away just before the break', () => {
    const press = real('Dumbbell Bench Press')
    const p = program([programDay(1, [lift(press, sets(3, 8, kg(40)), { id: 1 })])])
    const wish = { place: ['dumbbell', 'bench'], upTo: { dumbbell: kg(20) } }
    const from = day(-4)
    const past = [{ ...keepChange(changeWeek(p, wish, [], have, from, roles), wish, from) }]
    const history = [workout(day(-6), [done(press.id, ...times(3, 8, kg(40)))]), workout(from, [done(press.id, ...times(3, 13, kg(20)))])]
    const [eased] = weekBase(p, history, kgGear, MONDAY, { past }).program.days[0].exercises
    expect(eased.sets[0].target_weight).toBeGreaterThan(kg(30))
  })
})

describe('the program is edited while a change holds', () => {
  const without = (p: Program, id: number): Program => ({ ...p, days: p.days.filter((d) => d.id !== id) })
  const rest = (p: Program, id: number): Program => ({ ...p, days: p.days.map((d) => (d.id === id ? { ...d, is_rest_day: true, exercises: [] } : d)) })

  it('hides no day of the plan when the day a changed workout is saved as goes', () => {
    const p = upperLower()
    const c = keep(p, { days: 2 })
    const last = c.days[0].id!
    for (const now of [without(p, last), rest(p, last)]) {
      const week = shown(now, c)
      const covered = new Set(week.left.flatMap((d) => d.covers))
      expect(now.days.filter((d) => !d.is_rest_day).every((d) => covered.has(String(d.id)))).toBe(true)
      expect(week.left.every((d) => now.days.some((x) => x.id === d.id && !x.is_rest_day))).toBe(true)
    }
  })

  it('shows a lift added since, and an exercise swapped since', () => {
    const p = upperLower()
    const added = l('Face Pull', 3, 12)
    const swapped = { ...p.days[0].exercises[2], exercise: real('Dumbbell Shoulder Press'), exercise_id: real('Dumbbell Shoulder Press').id }
    const now: Program = { ...p, days: p.days.map((d): ProgramDay => (d.id === 1 ? { ...d, exercises: [...d.exercises.slice(0, 2), swapped, added] } : d)) }
    for (const wish of [{ days: 2 }, { minutes: 30 }]) {
      const day1 = shown(now, keep(p, wish)).left.find((d) => d.covers.includes('1'))!
      expect(names(day1)).toEqual(expect.arrayContaining(['Face Pull', 'Dumbbell Shoulder Press']))
      expect(names(day1)).not.toContain('Standing Military Press')
    }
  })
})
