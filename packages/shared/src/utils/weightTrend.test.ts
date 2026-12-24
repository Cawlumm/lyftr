import type { WeightLog } from '../types'
import { weekChange, weightTrend } from './weightTrend'

const log = (day: string, weight: number) => ({ weight, logged_on: day, logged_at: `${day}T12:00:00Z` }) as WeightLog

describe('weightTrend', () => {
  it('gives a day one point and averages the seven days ending on it', () => {
    const points = weightTrend([log('2026-12-10', 184), log('2026-12-10', 186), log('2026-12-05', 183), log('2026-12-01', 180)])
    expect(points.map((p) => [p.day, p.lbs])).toEqual([['2026-12-01', 180], ['2026-12-05', 183], ['2026-12-10', 185]])
    // Dec 1 is nine days before Dec 10, so it is not in that week.
    expect(points[2].average).toBe(184)
  })

  it('compares with a week before, and says nothing when there is nothing to compare', () => {
    const points = weightTrend([log('2026-12-01', 186), log('2026-12-09', 184)])
    expect(weekChange(points, '2026-12-09')).toBe(-2)
    expect(weekChange(points, '2026-12-20')).toBeNull()
    expect(weekChange(weightTrend([log('2026-12-09', 184)]), '2026-12-09')).toBeNull()
  })
})
