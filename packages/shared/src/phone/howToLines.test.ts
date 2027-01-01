import { readFileSync } from 'fs'
import { join } from 'path'
import { buildStarterPlan, type CatalogExercise } from './starterPlan'
import { hasHowToLines, howToLines } from '../utils/howToLines'
import type { Translate } from '../i18n'
import en from '../i18n/locales/en.json'
import es from '../i18n/locales/es.json'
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

const app = join(__dirname, '../../../../apps/app/src/components/figures/figures.generated.ts')
const mapped = [...readFileSync(join(__dirname, '../utils/howToLines.ts'), 'utf8').matchAll(/^  '?([a-z0-9-]+)'?: '(\w+)',$/gm)].map(([, slug, key]) => ({ slug, key }))

it('every exercise with a figure of ours has its three lines', () => {
  const drawn = new Set([...readFileSync(app, 'utf8').matchAll(/^  '([0-9a-f-]{36})': '/gm)].map(([, uid]) => uid))
  expect(drawn.size).toBeGreaterThan(150)
  const withFigure = catalog.exercises.filter((e) => drawn.has(e.id))
  expect(withFigure).toHaveLength(drawn.size)
  expect(withFigure.filter((e) => !hasHowToLines(e.slug)).map((e) => e.slug)).toEqual([])
})

// Asked for by name, as the app does: a slug that no longer follows from the name would show nothing.
it.each([['en', en], ['es', es]])('every mapped exercise is in the catalogue and says three lines in %s', (_, words) => {
  const lines = words.howToLines as Record<string, string>
  const t = ((key: string) => lines[key.replace('howToLines.', '')] ?? '') as unknown as Translate
  const bySlug = new Map(catalog.exercises.map((e) => [e.slug, e]))
  const wrong = mapped.filter(({ slug }) => {
    const exercise = bySlug.get(slug)
    const said = exercise ? howToLines(t, { name: exercise.name, is_custom: false }) : []
    return said.length !== 3 || said.some((line) => !line.trim())
  })
  expect(mapped.length).toBeGreaterThan(200)
  expect(wrong).toEqual([])
  expect(Object.keys(lines).sort()).toEqual([...new Set(mapped.map(({ key }) => key))].sort())
})
