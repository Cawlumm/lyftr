import * as fs from 'fs'
import * as path from 'path'
import committed from './cases/starterPlan.json'
import { runCases, type CaseFile } from './cases/runner'
import { buildStarterPlan, type BuiltPlan, type CatalogExercise } from './starterPlan'
import type { TrackingType } from '../utils/trackingType'

interface Variant {
  alone?: boolean
  remove?: string
  rows?: string[]
  queries: string[]
}

interface Input {
  rows: string[]
  variants: Variant[]
}

const exercise = (row: string): CatalogExercise => {
  const [id, slug, name, equipment, tracking, flag] = row.split('|')
  return {
    id: Number(id), slug, name, equipment, tracking_type: tracking as TrackingType,
    is_custom: flag === 'own', hidden: flag === 'hidden',
  }
}

function catalogOf(base: string[], v: Variant): CatalogExercise[] {
  const own = (v.rows ?? []).map(exercise)
  if (v.alone) return own
  const gone = new Set([...(v.remove?.split(',').map(Number) ?? []), ...own.map((e) => e.id)])
  return [...base.map(exercise).filter((e) => !gone.has(e.id)), ...own]
}

/** The line Go writes (starterPlanLine in backend/stores/phone_starter_test.go). */
function line(plan: BuiltPlan): string {
  const days = plan.days.map((day) => {
    const exercises = day.exercises.map(({ exercise_id, rest_seconds, sets }) => {
      const [first] = sets
      sets.forEach((s, i) => expect(s).toEqual({ ...first, set_number: i + 1, target_weight: 0, target_distance: 0 }))
      const target = first.target_duration ? `${first.target_reps}+${first.target_duration}s` : `${first.target_reps}`
      return `${exercise_id} ${sets.length}x${target} r${rest_seconds}`
    })
    return `#${day.name}:${exercises}`
  })
  return plan.name + plan.notes + days.join('')
}

const plans = (input: Input): string[] => input.variants.flatMap((v) => {
  // Backwards, because the phone promises the builder no order.
  const catalog = catalogOf(input.rows, v).reverse()
  return v.queries.map((query) => {
    const [goal, experience, days, equipment, locale, override] = query.split('|')
    const types = new Map(override ? override.split(',').map((o) => {
      const [id, type] = o.split(':')
      return [Number(id), type as TrackingType]
    }) : [])
    const plan = buildStarterPlan(
      { goal, experience, days_per_week: Number(days), equipment: equipment ? equipment.split(',') : [] },
      types.size ? catalog.map((e) => ({ ...e, tracking_type: types.get(e.id) ?? e.tracking_type })) : catalog,
      locale,
    )
    return plan ? line(plan) : ''
  })
})

it("uses the server's tables", () => {
  const here = fs.readFileSync(path.join(__dirname, '../utils/starterPlans.json'), 'utf8')
  const server = fs.readFileSync(path.join(__dirname, '../../../../backend/stores/starter_plans.json'), 'utf8')
  expect(here).toBe(server)
})

// PHONE_BIG_GRID: the file of every answer, written by the Go side on request.
const big = process.env.PHONE_BIG_GRID
runCases(big ? (JSON.parse(fs.readFileSync(big, 'utf8')) as CaseFile<Input, string[]>) : committed, plans)
