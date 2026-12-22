import { i18n, type ProgramExercise } from '@lyftr/shared'
import { setTargets } from './setTargets'

const ex = (tracking_type: string, sets: { target_reps?: number; target_duration?: number }[]) =>
  ({ exercise: { tracking_type }, sets }) as unknown as ProgramExercise
const line = (e: ProgramExercise) => setTargets(e, i18n.t)

describe('setTargets (en)', () => {
  it('says the reps, as a range when they differ', () => {
    expect(line(ex('weight_reps', [{ target_reps: 10 }, { target_reps: 10 }, { target_reps: 10 }]))).toBe('3 sets of 10 reps')
    expect(line(ex('weight_reps', [{ target_reps: 12 }, { target_reps: 8 }]))).toBe('2 sets of 8 to 12 reps')
    expect(line(ex('reps', [{ target_reps: 1 }]))).toBe('1 set of 1 rep')
  })
  it('a timed exercise says seconds, and never calls its placeholder reps reps', () => {
    expect(line(ex('time', [{ target_reps: 0, target_duration: 20 }, { target_duration: 20 }, { target_duration: 20 }]))).toBe('3 sets of 20 seconds')
    expect(line(ex('time', [{ target_reps: 30 }, { target_reps: 30 }]))).toBe('2 sets')
  })
  it('a time with no reps is a time, whatever the type says', () => {
    expect(line(ex('weight_reps', [{ target_reps: 0, target_duration: 20 }, { target_reps: 0, target_duration: 20 }]))).toBe('2 sets of 20 seconds')
  })
  it('with no target it is the set count alone', () => {
    expect(line(ex('weight_reps', [{ target_reps: 0 }]))).toBe('1 set')
  })
})
