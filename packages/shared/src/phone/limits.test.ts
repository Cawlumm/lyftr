import file from './cases/limits.json'
import { runCases, type CaseFile } from './cases/runner'
import * as limits from './limits'
import { phoneError } from '../backend'
import { apiErrorMessage } from '../client'

type Body = Record<string, any>
type Input = { kind: string; update?: boolean; sets?: number; others?: unknown[]; body: Body }

// The short forms of a case, as spread in backend/controllers/shared_limits_cases_test.go.
const spread = (v: any, i = 0): any => {
  if (v === '$i') return i
  if (Array.isArray(v)) {
    return v.flatMap((x) => (x?.$repeat ? Array.from({ length: x.$repeat }, (_, n) => spread(x.of, n + 1)) : [spread(x, i)]))
  }
  if (v === null || typeof v !== 'object') return v
  if (v.$text !== undefined) return v.$text.repeat(v.times)
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, spread(x, i)]))
}

// The two exercises the Go side puts there.
const known = new Set([1, 2])

const KINDS: Record<string, (body: any, input: Input) => limits.Refusal | null> = {
  workout: (body, { update }) => limits.workoutRefusal(body, { known, update }),
  workoutInfo: (body) => limits.workoutInfoRefusal(body),
  workoutSet: (body) => limits.workoutSetRefusal(body),
  addedSet: (body, { sets }) => limits.addedSetRefusal(body, sets || 1),
  program: (body) => limits.programRefusal(body, known),
  dayOrder: (body) => limits.programDayOrderRefusal(body),
  dayAdd: (body) => limits.addedDayRefusal(body),
  exercisesAdd: (body) => limits.addedExercisesRefusal(body, known),
  exerciseUpdate: (body) => limits.programExerciseRefusal(body, known),
  exerciseOrder: (body) => limits.programExerciseOrderRefusal(body),
  weight: (body, { update }) => limits.weightRefusal(body, update),
  food: (body, { update }) => limits.foodRefusal(body, update),
  savedFood: (body) => limits.savedFoodRefusal(body),
  exercise: (body, { others, update }) =>
    limits.customExerciseRefusal(body, { others: spread(others ?? []).map(String), update }),
  settings: (body) => limits.settingsRefusal(body),
  starter: (body) => limits.starterRefusal(body),
}

runCases(file as unknown as CaseFile<Input, unknown>, (input) => KINDS[input.kind](spread(input.body), input))

it('is worded as the server words it', () => {
  const { status, code, params } = limits.weightRefusal({ weight: 2001 })!
  expect(apiErrorMessage(phoneError(status, code, params), 'fallback')).toBe('Weight must be 2000 or less.')
})

it('hands over what the server would store', () => {
  expect(limits.trimmedFood({ name: ' Oats ', meal: 'lunch' })).toEqual({ name: 'Oats', brand: '', meal: 'lunch' })
  expect(limits.normaliseWorkoutInfo({ name: ' Legs ' })).toEqual({ name: 'Legs' })
  expect(limits.normaliseSettings({ display_name: ' Al ' })).toEqual({ display_name: 'Al' })
})
