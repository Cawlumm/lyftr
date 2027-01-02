import { planMinutes, shortExerciseName } from '@lyftr/shared'
import { kg, kgGear, lift, MONDAY, program, programDay, realCatalog, sets } from '@lyftr/shared/src/pro/fixtures'
import type { ChangedDay, Wish } from '@lyftr/shared/src/pro/types'
import { previewWeek } from '@lyftr/shared/src/pro/week'
import roles from '@lyftr/shared/src/utils/starterPlans.json'
import bundled from '../../../assets/exercises.json'
import { SCENES, type Named, type Scene } from './scenes'

const have = realCatalog()
const real = (name: string) => have.find((e) => e.name === name)!
const named = (id: number): Named => {
  const e = bundled.exercises.find((x) => x.n === id)!
  return { en: shortExerciseName(e.name), es: shortExerciseName(e.name_es) }
}

const plan = programDay(1, ([
  ['Barbell Bench Press - Medium Grip', 4, 8, 120],
  ['Bent Over Barbell Row', 4, 8, 120],
  ['Barbell Shoulder Press', 3, 8, 90],
  ['Barbell Curl', 3, 10, 90],
] as const).map(([name, count, reps, rest], i) => lift(real(name), sets(count, reps, kg(40)), { id: 10 + i, rest_seconds: rest })))
const ask = (wish: Wish): ChangedDay => previewWeek({ program: program([plan]), wish, history: [], have, gear: kgGear, today: MONDAY, roles }).days[0]
const rowsOf = (exercises: ChangedDay['exercises']) => exercises.map((l) => ({ name: named(l.exercise_id), sets: l.sets.length }))
const filled = (scene: Scene) => scene.rows.filter((r) => r !== null)

const [asPlanned, lessTime] = SCENES

it('shows the plan with the minutes the app says of it', () => {
  expect(rowsOf(plan.exercises as ChangedDay['exercises'])).toEqual(asPlanned.rows)
  expect(planMinutes(plan)).toBe(asPlanned.minutes)
})

it('with 30 minutes, shows what the rules make of it and what they leave out', () => {
  const day = ask({ minutes: 30 })
  expect(day.met).toBe(true)
  expect(rowsOf(day.exercises)).toEqual(filled(lessTime))
  expect(day.minutes).toBe(lessTime.minutes)
  expect(day.why.filter((r) => r.code === 'dropped').map((r) => named(r.exercise_id))).toEqual([lessTime.left])
})
