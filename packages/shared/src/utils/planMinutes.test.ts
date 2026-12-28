import { planMinutes } from './planMinutes'
import type { ProgramDay } from '../types'

const ex = (sets: number, rest?: number, more = {}) => ({ rest_seconds: rest, sets: Array.from({ length: sets }, () => ({ target_reps: 10, ...more })) })
const day = (...exercises: object[]) => ({ exercises }) as unknown as ProgramDay

describe('planMinutes', () => {
  it('a new lifter\'s day in a gym: about 35 min to build muscle, 45 to get stronger', () => {
    expect(planMinutes(day(ex(3, 90), ex(3, 90), ex(3, 90), ex(3, 90), ex(2, 60)))).toBe(35)
    expect(planMinutes(day(ex(3, 150), ex(3, 120), ex(3, 120), ex(3, 120), ex(2, 90)))).toBe(45)
  })
  it('a long hold counts as long as it is, and a missing rest as a usual one', () => {
    expect(planMinutes(day(ex(5, 60, { target_duration: 300 })))).toBe(30)
    expect(planMinutes(day(ex(3), ex(3)))).toBe(15)
  })
  it('is never nothing for a day with something in it, and nothing for one without', () => {
    expect(planMinutes(day(ex(1, 0)))).toBe(5)
    expect(planMinutes(day())).toBe(0)
  })
})
