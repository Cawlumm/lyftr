import type { ProgramDay } from '../types'
import { acceptOffer, dayOffer, plannedLifts } from './planDay'
import { activeSessionExercisesForDay } from './programUtils'

const up = { target_reps: 8, target_weight: 185, suggested_reps: 8, suggested_weight: 190 }
const day = {
  order_index: 0, is_rest_day: false,
  exercises: [
    { exercise_id: 1, exercise: { name: 'Bench', equipment: 'barbell' }, sets: [{ id: 1, set_number: 1, ...up }, { id: 2, set_number: 2, ...up }] },
    { exercise_id: 2, exercise: { name: 'Press', equipment: 'barbell' }, sets: [{ id: 3, set_number: 1, target_reps: 8, target_weight: 95, suggested_reps: 8, suggested_weight: 100 }] },
    { exercise_id: 3, exercise: { name: 'Fly', equipment: 'cable' }, sets: [{ id: 4, set_number: 1, target_reps: 12, target_weight: 30 }] },
  ],
} as unknown as ProgramDay

it('offers one amount when every lift goes up by it, and takes it on the day', () => {
  const offer = dayOffer(day)!
  expect(offer).toEqual({ setIds: [1, 2, 3], lifts: 2, more: 5 })
  const before = plannedLifts(activeSessionExercisesForDay(day))
  const after = plannedLifts(activeSessionExercisesForDay(acceptOffer(day, offer.setIds)), before)
  expect(after.map((l) => [l.sets, l.reps, l.weight, l.was])).toEqual([[2, 8, 190, 185], [1, 8, 100, 95], [1, 12, 30, undefined]])
  expect(dayOffer(acceptOffer(day, offer.setIds))).toBeNull()
})

it('offers nothing when nothing waits', () => {
  expect(dayOffer({ ...day, exercises: [day.exercises[2]] })).toBeNull()
})

it('carries the lasting id of a catalogue exercise only, and does without the exercise', () => {
  const [bench, press, fly] = activeSessionExercisesForDay(day)
  const lifts = plannedLifts([
    { ...bench, exercise: { ...bench.exercise, uid: 'a' } },
    { ...press, exercise: { ...press.exercise, uid: 'b', is_custom: true } },
    { ...fly, exercise: undefined as unknown as typeof fly.exercise },
  ])
  expect(lifts.map((l) => l.uid)).toEqual(['a', undefined, undefined])
})
