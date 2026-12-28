import { buildStarterPlan, type CatalogExercise } from './starterPlan'
import { hasHowToLines } from '../utils/howToLines'
import catalog from '../../../../apps/app/assets/exercises.json'

// A new lifter is shown an exercise in our own words before its first set, so every one a plan of
// theirs can hold needs them. A pick added to the tables without lines fails here.
it('every exercise in a new lifter\'s plan has its three lines', () => {
  const exercises = catalog.exercises.map((e) => ({ ...e, id: e.n })) as unknown as CatalogExercise[]
  const slugs = new Map(exercises.map((e) => [e.id, e.slug]))
  const gear = ['barbell', 'dumbbell', 'machine', 'cable', 'kettlebells', 'bands', 'e-z-curl-bar', 'exercise-ball', 'medicine-ball']
  const missing = new Set<string>()
  for (let mask = 0; mask < 1 << gear.length; mask++) for (const goal of ['build_muscle', 'get_stronger', 'lose_weight', 'stay_consistent']) for (const days_per_week of [2, 3, 4, 5, 6]) {
    const plan = buildStarterPlan({ goal, experience: 'new', days_per_week, equipment: gear.filter((_, i) => mask & (1 << i)) }, exercises)
    for (const day of plan?.days ?? []) for (const { exercise_id } of day.exercises) if (!hasHowToLines(slugs.get(exercise_id)!)) missing.add(slugs.get(exercise_id)!)
  }
  expect([...missing]).toEqual([])
}, 60_000)
