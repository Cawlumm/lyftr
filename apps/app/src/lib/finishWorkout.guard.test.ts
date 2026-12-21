import { offenders } from '../testing/sourceScan'

// Finish has one implementation. A layout that calls workoutAPI.create itself skips the
// outbox: with no signal the workout is lost, and a lost response makes a duplicate.
it('only finishWorkout, the outbox binding and the log-a-workout form create workouts', () => {
  const allowed = (p: string) => p === 'src/lib/lyftr.ts' || p === 'app/(tabs)/workouts/new.tsx'
  expect(offenders([/workoutAPI\.create\(/]).filter((p) => !allowed(p))).toEqual([])
})

it('both layouts finish through finishWorkout', () => {
  const callers = offenders([/finishWorkout\(\)/])
  expect(callers.some((p) => /workouts[\\/]active\.tsx$/.test(p))).toBe(true)
  expect(callers.some((p) => /GymModeWorkout\.tsx$/.test(p))).toBe(true)
})

it('both layouts leave through leaveFinishedWorkout, so the first finish shows its screen in either', () => {
  const callers = offenders([/leaveFinishedWorkout\(\)/])
  expect(callers.some((p) => /workouts[\\/]active\.tsx$/.test(p))).toBe(true)
  expect(callers.some((p) => /GymModeWorkout\.tsx$/.test(p))).toBe(true)
})
