import roles from '../utils/starterPlans.json'
import { activeSessionExercisesForDay } from '../utils/programUtils'
import { fillFromLast } from '../utils/lastSets'
import { endChange, keepChange } from './different'
import { deepFreeze, exercise, kg, kgGear, lift, MONDAY, program, programDay, realCatalog, sets } from './fixtures'
import { AWAY_DAYS, madeUpHistory, MADE_UP_WEEKS } from './try/history'
import { addedSet } from '../utils/lastSets'
import { workoutDay } from '../utils/dateUtils'
import { changedSession, keptWeek, withCovered, previewWeek, weekBase } from './week'
import { numbered } from './weekDoc'

const squat = exercise(1, 'quadriceps', 'barbell', { name: 'Barbell Squat' })
const bench = exercise(2, 'chest', 'barbell', { name: 'Barbell Bench Press - Medium Grip' })
const row = exercise(3, 'middle-back', 'barbell', { name: 'Bent Over Barbell Row' })
const l = (e: typeof squat, id: number, weight = 40) => ({ ...lift(e, sets(3, 8, kg(weight))), id })
const plan = () => program([
  programDay(1, [l(squat, 11), l(bench, 12)]),
  programDay(2, [l(row, 13)]),
  programDay(3, [l(squat, 14), l(bench, 15)]),
  programDay(4, [l(row, 16)]),
])
const today = MONDAY
const preview = (wish: Parameters<typeof previewWeek>[0]['wish'], away = false, history = madeUpHistory(plan(), today, kgGear, { away })) =>
  previewWeek({ program: plan(), wish, history, have: realCatalog(), gear: kgGear, today, roles })

describe('made-up history', () => {
  const history = madeUpHistory(plan(), today, kgGear)

  it('is twelve weeks of the plan, the same every time, ending before today', () => {
    expect(madeUpHistory(plan(), today, kgGear)).toEqual(history)
    expect(history).toHaveLength(MADE_UP_WEEKS * 4)
    const days = history.map(workoutDay)
    expect(days).toEqual([...days].sort())
    expect(days[days.length - 1] < today).toBe(true)
  })

  it('holds no weight above the plan and no set it does not have', () => {
    for (const w of history) for (const e of w.exercises) {
      expect(e.sets!.length).toBe(3)
      for (const s of e.sets!) expect(s.weight).toBeLessThanOrEqual(kg(40))
    }
  })

  it('stops five weeks ago when asked to be away', () => {
    const away = madeUpHistory(plan(), today, kgGear, { away: true })
    expect(weekBase(plan(), away, kgGear, today).back?.away).toBe(AWAY_DAYS)
    expect(weekBase(plan(), history, kgGear, today).back).toBeNull()
  })
})

describe('after a break', () => {
  it('asks less, never more than planned, and says so', () => {
    const { days } = preview({}, true)
    expect(days).toHaveLength(4)
    for (const d of days) for (const x of d.exercises) {
      expect(x.sets.length).toBeLessThanOrEqual(3)
      for (const s of x.sets) {
        expect(s.target_weight).toBeLessThan(kg(40))
        expect(s.target_reps).toBeLessThanOrEqual(8)
      }
      expect(d.why.some((r) => r.code === 'back')).toBe(true)
    }
  })

  it('never goes above the plan, whatever was once lifted', () => {
    const heavy = madeUpHistory(program([programDay(1, [l(squat, 11, 100)])]), today, kgGear, { away: true })
    const { program: eased } = weekBase(plan(), heavy, kgGear, today)
    for (const s of eased.days[0].exercises[0].sets) expect(s.target_weight).toBeLessThanOrEqual(kg(40))
  })

  it('is what every other wish starts from', () => {
    const [d] = preview({ days: 1 }, true).days
    for (const s of d.exercises.flatMap((x) => x.sets)) expect(s.target_weight).toBeLessThan(kg(40))
  })
})

describe('a kept week', () => {
  const agreed = () => keepChange(preview({ days: 2 }).days, { days: 2 }, today)
  const kept = () => [agreed()]

  it('shows the two changed days and leaves the plan alone', () => {
    const p = deepFreeze(plan())
    const week = keptWeek(p, kept(), new Set(), kgGear, today)!
    expect(week.left.map((d) => [d.id, d.covers])).toEqual([[2, ['1', '2']], [4, ['3', '4']]])
    expect(week.program.days.map((d) => d.id)).toEqual([2, 4])
    expect(week.program.current_day_index).toBe(0)
    expect(p.days).toHaveLength(4)
  })

  it('goes on to the next changed day once one is done, and then reads as the plan', () => {
    const one = keptWeek({ ...plan(), current_day_index: 2, done_day_ids: [2] }, kept(), new Set([2]), kgGear, today)!
    expect(one.left.map((d) => d.id)).toEqual([4])
    expect(one.program.days.map((d) => d.id)).toEqual([4])
    const p = plan()
    expect(keptWeek(p, kept(), new Set([2, 4]), kgGear, today)!.program).toBe(p)
  })

  it('holds for this week only', () => {
    expect(keptWeek(plan(), kept(), new Set(), kgGear, '2026-03-09')).toBeNull()
  })
})

describe('starting a changed day', () => {
  const last = { 1: { exercise_id: 1, started_at: '2026-01-01T00:00:00Z', tz_offset_minutes: 0, sets: [{ reps: 8, weight: kg(100), duration: 0, distance: 0 }] } }
  const blank = () => program([programDay(1, [{ ...lift(squat, sets(3, 8, 0)), id: 11 }])])
  const start = (day: Parameters<typeof changedSession>[0]) =>
    changedSession(day, activeSessionExercisesForDay(day), last, kgGear)

  it('fills nothing above what is there at the other place', () => {
    const [day] = preview({ days: 1 }).days
    const capped = { ...day, exercises: [{ ...blank().days[0].exercises[0], most: kg(20) }] }
    expect(start(capped)[0].sets.map((s) => s.actual_weight)).toEqual([kg(20), kg(20), kg(20)])
  })

  it('fills less than last time after a break', () => {
    const day = { ...previewWeek({ program: blank(), wish: {}, history: [], have: [], gear: kgGear, today, roles }).days[0], ease: 0.9, began: today }
    expect(start(day)[0].sets[0].actual_weight).toBeLessThan(kg(100))
  })

  it('leaves a weight done for far fewer reps out, eased or capped, and keeps the ones it sets itself', () => {
    const tens = (over: object, weight = 0) => ({ ...preview({ days: 1 }).days[0], exercises: [{ ...lift(squat, sets(2, 12, weight)), id: 11, ...over }] })
    expect(start(tens({ most: kg(90) }))[0].sets.map((s) => s.actual_weight)).toEqual([0, 0])
    expect(start({ ...tens({}), ease: 0.9, began: today })[0].sets.map((s) => s.actual_weight)).toEqual([0, 0])
    expect(start(tens({}, kg(60)))[0].sets.map((s) => s.actual_weight)).toEqual([kg(60), kg(60)])
  })

  it('knows its exercises as the server names them, so each has its figure', () => {
    const plain = blank()
    plain.days[0].exercises[0].exercise = { ...squat, uid: 'squat' }
    const [day] = previewWeek({ program: numbered(plain), wish: {}, history: [], have: [], gear: kgGear, today, roles }).days
    expect(day.exercises[0].exercise!.uid).toBeUndefined()
    // A kept week is read back from storage.
    expect(start(JSON.parse(JSON.stringify(day)))[0].exercise).toEqual({ ...squat, uid: 'squat' })
  })

  it('cuts a capped lift loose from the plan’s sets', () => {
    const [day] = previewWeek({ program: plan(), wish: { place: ['barbell', 'bench', 'rack'], upTo: { barbell: kg(30) } }, history: [], have: [], gear: kgGear, today, roles }).days
    expect(start(day)[0].sets.every((s) => s.program_set_id === undefined && s.actual_weight === kg(30))).toBe(true)
  })
})

describe('after a changed day has started', () => {
  const set = (weight: number) => ({ reps: 8, weight: kg(weight), duration: 0, distance: 0 })
  const last = { 1: { exercise_id: 1, started_at: '2026-01-01T00:00:00Z', tz_offset_minutes: 0, sets: [set(10), set(40)] } }
  const started = () => {
    const [day] = preview({ days: 1 }).days
    const capped = { ...day, exercises: [{ ...lift(squat, sets(1, 8, 0)), id: 11, most: kg(20) }] }
    return changedSession(capped, activeSessionExercisesForDay(capped), last, kgGear)
  }

  it('Add set follows the set before it, not last time\'s heavier one', () => {
    const exercises = started()
    const [prev] = exercises[0].sets
    const added = addedSet(exercises, 0, prev, { ...prev, set_number: 2 }, last)
    expect(added.actual_weight).toBe(kg(10))
  })

  it('last time arriving late fills in nothing', () => {
    const exercises = started()
    const blank = [{ ...exercises[0], sets: exercises[0].sets.map((s) => ({ ...s, actual_weight: 0, actual_reps: 0, target_reps: 0, target_from_last: undefined })) }]
    expect(fillFromLast(blank, last)).toEqual(blank)
  })
})

describe('covered days', () => {
  const started = [{ id: 2, day: today, covers: [1, 2] }]
  const server = (done: number[], due: number) => ({ ...plan(), done_day_ids: done, current_day_index: due })
  const trained = [{ program_day_id: 2, day: today }]

  it('are done while the workout that covered them is in the round', () => {
    const marked = withCovered(server([2], 2), started, trained)
    expect(marked.done_day_ids).toEqual([2, 1])
    expect(marked.current_day_index).toBe(2)
  })

  it('are never the day due', () => {
    expect(withCovered(server([2], 0), started, trained).current_day_index).toBe(2)
  })

  it('leave the plan as the server says once the round has moved on', () => {
    const next = server([], 0)
    expect(withCovered(next, started, [])).toBe(next)
  })

  it('are not marked by the same day trained on another date', () => {
    const marked = server([2], 2)
    expect(withCovered(marked, started, [{ program_day_id: 2, day: '2026-03-09' }])).toBe(marked)
  })

  it('end the round when nothing else is left', () => {
    expect(withCovered(server([2, 3, 4], 0), started, trained).done_day_ids).toEqual([])
  })
})
