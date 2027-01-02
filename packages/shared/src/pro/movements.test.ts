import { buildStarterPlan, type CatalogExercise } from '../phone/starterPlan'
import roles from '../utils/starterPlans.json'
import { changeWeek, movementOf } from './different'
import { exercise, lift, MONDAY, program, programDay, realCatalog, sets } from './fixtures'

const catalog = realCatalog()
const byId = new Map(catalog.map((e) => [e.id, e]))
const GYM = ['barbell', 'dumbbell', 'cable', 'machine', 'bands', 'kettlebells', 'e-z-curl-bar', 'medicine-ball', 'exercise-ball']

const plans = [1, 2, 3, 4, 5, 6].flatMap((days_per_week) => ['new', 'some', 'experienced'].flatMap((experience) =>
  Object.keys(roles.prescriptions.new).flatMap((goal) => {
    const built = buildStarterPlan({ days_per_week, experience, goal, equipment: GYM }, catalog.map((e) => ({ ...e, slug: '' } as CatalogExercise)))
    if (!built) return []
    const days = built.days.map((d, i) => programDay(i + 1, d.exercises.map((x, n) => ({ ...lift(byId.get(x.exercise_id)!, x.sets), id: (i + 1) * 100 + n }))))
    return [{ name: `${days_per_week} days, ${experience}, ${goal}`, experience, p: program(days) }]
  })))

describe('one movement once a workout', () => {
  it('has the plans to go over', () => expect(plans.length).toBeGreaterThan(40))

  it.each([['dumbbells', ['dumbbell']], ['dumbbells and a bench', ['dumbbell', 'bench']], ['bands', ['bands']]])('puts in no second of a movement with %s', (_, place) => {
    const twice: string[] = []
    for (const { name, experience, p } of plans) {
      for (const wish of [{ place }, { place, days: 2 }]) {
        for (const day of changeWeek(p, wish, [], catalog, MONDAY, roles, experience)) {
          for (const [i, l] of day.exercises.entries()) {
            const other = day.exercises.slice(i + 1).find((o) => (l.standsFor || o.standsFor) && movementOf(o.exercise) === movementOf(l.exercise))
            if (other) twice.push(`${name}: ${l.exercise.name} + ${other.exercise.name}`)
          }
        }
      }
    }
    expect([...new Set(twice)]).toEqual([])
  })

  it('leaves a pull-up out where the only dumbbell move left is the row the day has, and says so', () => {
    const row = exercise(1, 'middle-back', 'barbell', { name: 'Bent Over Barbell Row' })
    const pull = exercise(2, 'lats', 'body-only', { name: 'Pullups' })
    const have = ['Bent Over Two-Dumbbell Row', 'Bent Over Two-Dumbbell Row With Palms In'].map((n) => catalog.find((e) => e.name === n)!)
    const [day] = changeWeek(program([programDay(1, [lift(pull, sets(3, 8, 0)), lift(row, sets(3, 8, 100))])]), { place: ['dumbbell'] }, [], have, MONDAY, roles)
    expect(day.exercises.map((e) => movementOf(e.exercise))).toEqual(['bent-over row'])
    expect(day.missing).toEqual([{ exercise_id: 2, muscle: 'lats' }])
  })
})
