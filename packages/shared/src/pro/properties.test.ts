// What the plan never does (plan section 3.5), held for every output of many made-up plans.

import roles from '../utils/starterPlans.json'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { displayToLbs, lbsToDisplay } from '../utils/weight'
import type { ProgramExercise } from '../types'
import { forecast, startRun, thisWeek } from './ahead'
import { changeWeek, type Wish } from './different'
import { bigStep, grid } from './step'
import { day, deepFreeze, done, exercise, lift, MONDAY, program, programDay, random, sets, times, workout } from './fixtures'
import { liftKey, type Ahead, type Gear, type Trained, type Week } from './types'

const MUSCLES = ['quadriceps', 'hamstrings', 'chest', 'shoulders', 'lats', 'middle-back', 'biceps', 'triceps', 'calves', 'abdominals']
const GEAR = ['barbell', 'dumbbell', 'machine', 'cable', 'body-only', 'bands']

function scene(seed: number) {
  const r = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]
  const int = (from: number, to: number) => from + Math.floor(r() * (to - from + 1))
  const gear: Gear = { weight_unit: pick(['kg', 'lbs'] as const) }
  const catalog = Array.from({ length: 30 }, (_, i) =>
    exercise(i + 1, pick(MUSCLES), pick(GEAR), i % 9 === 8 ? { tracking_type: 'time' } : {}))
  const inUnit = (e: (typeof catalog)[number]) => {
    const { inc, base } = grid(e.equipment, gear)
    return e.equipment === 'body-only' || e.equipment === 'bands' ? 0 : displayToLbs(base + int(1, 30) * inc, gear.weight_unit)
  }
  const days = Array.from({ length: int(2, 6) }, (_, d) => {
    const own = [...catalog].sort(() => r() - 0.5).slice(0, int(3, 7))
    let group = 0
    return programDay(d + 1, own.map((e, i) => lift(e,
      e.tracking_type === 'time' ? sets(int(1, 4), 0, 0, { target_duration: int(2, 14) * 5 }) : sets(int(1, 5), int(3, 12), inUnit(e)),
      { superset_group: i % 2 === 0 && r() < 0.3 ? ++group : group && i % 2 === 1 && r() < 0.9 ? group : null })))
  })
  const p = program(days, { current_day_index: int(0, days.length - 1) })
  let at = 0
  const history: Trained[] = []
  for (let i = 0; i < int(0, 30); i++) {
    at += r() < 0.08 ? int(14, 90) : int(1, 4)
    const d = pick(days)
    history.push(workout(day(0, at - 20), d.exercises.map((l: ProgramExercise) => {
      const planned = l.sets[0]
      const reps = Math.max(1, (planned.target_reps || 8) + int(-3, 3))
      const w = planned.target_weight * pick([0.8, 1, 1, 1, 1.05])
      const made = done(l.exercise_id, ...times(Math.max(1, l.sets.length + int(-1, 0)), reps, w))
      return planned.target_duration ? { ...made, sets: made.sets.map((s) => ({ ...s, reps: 0, duration: planned.target_duration! + int(-5, 5) })) } : made
    }), { program_day_id: d.id, duration: int(600, 5400) }))
  }
  const ahead: Ahead = { v: 1, run: startRun(p, MONDAY, { weeks: pick([6, 8] as const), easier: r() < 0.8 }), change: null }
  return { r, pick, int, gear, catalog, p, history, ahead, today: day(0, Math.max(0, at - 20) + int(0, 20)) }
}

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1)

describe('every week it works out', () => {
  it('keeps steps, sets and plates, and changes nothing it was given', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      deepFreeze([s.p, s.history, s.ahead, s.gear])
      const weeks: Week[] = [thisWeek(s.p, s.ahead, s.history, s.gear, s.today), ...forecast(s.p, s.ahead, s.history, s.gear, s.today).slice(1)]
      for (const [n, week] of weeks.entries()) {
        week.days.forEach((d, di) => d.exercises.forEach((l, li) => {
          const planned = s.p.days[di].exercises[li]
          expect(l.sets.length).toBeGreaterThanOrEqual(1)
          expect(l.sets.length).toBeLessThanOrEqual(planned.sets.length)
          if (l === planned) return
          const unit = s.gear.weight_unit
          const equipment = l.exercise.equipment
          const { inc, base } = grid(equipment, s.gear)
          const lifted = s.history.flatMap((w) => w.exercises).filter((e) => e.exercise_id === l.exercise_id).flatMap((e) => e.sets.map((x) => x.weight))
          const before = n ? weeks[n - 1].days[di].exercises[li].sets : []
          l.sets.forEach((set, i) => {
            const was = planned.sets[i]
            if (set.target_weight === was.target_weight) return
            const now = lbsToDisplay(set.target_weight, unit)
            // On a step of the gear, unless it is simply what the person lifted.
            const own = lifted.some((w) => Math.abs(w - set.target_weight) <= 0.05)
            if (!own) expect(Math.abs((now - base) / inc - Math.round((now - base) / inc)) * inc).toBeLessThan(0.05)
            // No more than a tenth (or one step of the gear) over the most ever lifted or planned,
            // and from one week to the next.
            const top = Math.max(was.target_weight, ...lifted, ...(n ? [before[0].target_weight] : []))
            const eased = n && (weeks[n - 1].kind === 'back' || week.kind === 'easier')
            const from = n && !eased ? before[0].target_weight : top
            const most = bigStep(from, equipment, s.gear) ? lbsToDisplay(from, unit) + inc : lbsToDisplay(from, unit) * 1.1
            expect(now).toBeLessThanOrEqual(most + 0.05)
          })
        }))
      }
    }
  })

  it('gives the same answer whatever the clock says', () => {
    const answers = () => SEEDS.slice(0, 50).map((seed) => {
      const s = scene(seed)
      return forecast(s.p, s.ahead, s.history, s.gear, s.today).map((w) => w.days.map((d) => d.exercises.map((l) => l.sets.map((x) => [x.target_weight, x.target_reps, x.target_duration]))))
    })
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2020-01-01T00:00:00Z'))
    const then = answers()
    jest.setSystemTime(new Date('2031-07-15T23:59:00Z'))
    expect(answers()).toEqual(then)
    jest.useRealTimers()
  })
})

// The free offer is waiting on every set, so the program's target holds nothing back: what is asked
// has to come from the history itself.
describe('what a lift’s past may raise', () => {
  it('is never more than a step over what was done in full, in that day, lately', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const p = { ...s.p, days: s.p.days.map((d) => ({ ...d, exercises: d.exercises.map((l) => ({ ...l, sets: l.sets.map((x) => ({ ...x, suggested_weight: 1e6 })) })) })) }
      const session = (on: string, share: number, count: (n: number) => number) => s.p.days.map((d) =>
        workout(on, d.exercises.map((l) => done(l.exercise_id, ...times(count(l.sets.length), l.sets[0].target_reps || 8, l.sets[0].target_weight * share))), { program_day_id: d.id }))
      // Heavy singles here and there, a heavy full day long ago and a short light one just before.
      const history = [
        ...session(day(-60), 2, (n) => n),
        ...s.history.map((w) => ({ ...w, exercises: w.exercises.map((e) => (s.r() < 0.3 && e.sets[0]?.weight
          ? { ...e, sets: [...e.sets, { set_number: 9, reps: e.sets[0].reps || 1, weight: e.sets[0].weight * 1.6 }] } : e)) })),
        ...session(day(0, -1), 0.8, () => 1),
      ].filter((w) => w.started_at.slice(0, 10) <= s.today)
      const week = thisWeek(p, s.ahead, history, s.gear, s.today)
      week.days.forEach((d, di) => d.exercises.forEach((l, li) => {
        const planned = p.days[di].exercises[li]
        const unit = s.gear.weight_unit
        const target = planned.sets[0].target_weight
        if (!target) return
        const r = s.ahead.run!.targets[liftKey(planned)].reps
        const mine = history.filter((w) => w.program_day_id === p.days[di].id)
          .sort((a, b) => a.started_at.localeCompare(b.started_at))
        const before = mine.filter((w) => w.started_at.slice(0, 10) < MONDAY).slice(-1)
        const full = [...before, ...mine.filter((w) => w.started_at.slice(0, 10) >= MONDAY)].flatMap((w) => {
          const sets = w.exercises.filter((e) => e.exercise_id === l.exercise_id).flatMap((e) => e.sets)
          const weights = sets.filter((x) => x.reps >= r).map((x) => x.weight).sort((a, b) => b - a)
          return weights.length >= planned.sets.length ? [weights[planned.sets.length - 1]] : []
        })
        const ref = Math.max(target, ...full)
        const equipment = l.exercise.equipment
        const most = bigStep(ref, equipment, s.gear) ? lbsToDisplay(ref, unit) + grid(equipment, s.gear).inc : lbsToDisplay(ref, unit) * 1.1
        const now = lbsToDisplay(Math.max(...l.sets.map((x) => x.target_weight)), unit)
        expect({ seed, over: Math.max(0, now - most - 0.05) }).toEqual({ seed, over: 0 })
      }))
    }
  })
})

describe('every changed week', () => {
  it('holds no lift twice, no more days than chosen, no set beyond the plan', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const wish: Wish = {
        ...(s.r() < 0.5 && { place: GEAR.filter(() => s.r() < 0.5) }),
        ...(s.r() < 0.6 && { days: s.int(1, 6) }),
        ...(s.r() < 0.5 && { minutes: s.pick([20, 30, 45]) }),
      }
      deepFreeze([s.p, s.history, s.catalog, wish])
      const out = changeWeek(s.p, wish, s.history, s.catalog, s.today, roles)
      if (wish.days) expect(out.length).toBeLessThanOrEqual(wish.days)
      expect(out.flatMap((d) => d.covers).sort()).toEqual(s.p.days.map((d) => String(d.id)).sort())
      let total = 0
      for (const d of out) {
        expect(new Set(d.exercises.map((e) => e.exercise_id)).size).toBe(d.exercises.length)
        d.exercises.forEach((e) => {
          expect(e.sets.length).toBeGreaterThanOrEqual(1)
          if (wish.place && !e.sets[0].id && e.id == null) expect(e.sets.every((x) => x.target_weight === 0)).toBe(true)
          if (wish.place) expect([...wish.place, 'body-only']).toContain(e.exercise.equipment)
        })
        total += d.exercises.reduce((n, e) => n + e.sets.length, 0)
      }
      const all = s.p.days.reduce((n, d) => n + d.exercises.reduce((m, e) => m + e.sets.length, 0), 0)
      expect(total).toBeLessThanOrEqual(all)
    }
  })
})

// The rule files stay out of everything the free app loads. Reading whether somebody has Pro
// (`access.ts`) is not a rule, and neither is which change a day has (`dated.ts`) or how
// one is written down (`weekDoc.ts`).
describe('the free app', () => {
  it('imports no rule from here', () => {
    const src = join(__dirname, '..')
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === 'pro' ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [])
    const rules = /^(?!import type ).*from '[^']*\/pro(\/(ahead|comeback|different|gear|pace|step|trained|types|week))?'/m
    expect(files(src).filter((f) => !f.includes('.test.') && rules.test(readFileSync(f, 'utf8')))).toEqual([])
  })
})
