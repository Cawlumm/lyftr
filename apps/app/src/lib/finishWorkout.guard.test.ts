import { offenders } from '../testing/sourceScan'

// Finish has one implementation. A layout that calls workoutAPI.create itself skips the
// outbox: with no signal the workout is lost, and a lost response makes a duplicate.
it('only finishWorkout, the outbox binding and logging a past workout create workouts', () => {
  const allowed = (p: string) => p === 'src/lib/lyftr.ts' || p === 'src/components/workouts/LogPast.tsx'
  expect(offenders([/workoutAPI\.create\(/]).filter((p) => !allowed(p))).toEqual([])
})

// The plate and the list are one screen, so there is one Finish and one way out of it.
it('the workout finishes through finishWorkout', () => {
  expect(offenders([/(?<!function )finishWorkout\(/]).some((p) => /GymModeWorkout\.tsx$/.test(p))).toBe(true)
})

it('the workout leaves through leaveFinishedWorkout, so the first finish shows its screen', () => {
  expect(offenders([/leaveFinishedWorkout\(\)/]).some((p) => /GymModeWorkout\.tsx$/.test(p))).toBe(true)
})
