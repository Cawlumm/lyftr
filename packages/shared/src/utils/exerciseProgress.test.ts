import type { ExerciseProgressPoint } from '../types'
import { i18n } from '../i18n'
import { metricsFor, seriesFor, trend, formatSets, defaultRange } from './exerciseProgress'

const pt = (over: Partial<ExerciseProgressPoint> = {}): ExerciseProgressPoint => ({
  workout_id: 1, name: 'Push', started_at: '2026-10-01T12:00:00Z', sets: [],
  est_1rm: 100, max_weight: 90, volume: 1000, best_reps: 10, total_reps: 30, max_added: 0,
  is_record: false, count: 1, ...over,
})

describe('metricsFor', () => {
  it('lists the weighted metrics with their kinds', () => {
    expect(metricsFor(false).map((m) => [m.id, m.kind])).toEqual([
      ['est_1rm', 'weight'], ['max_weight', 'weight'], ['volume', 'volume'],
    ])
  })
  it('lists the bodyweight metrics with their kinds', () => {
    expect(metricsFor(true).map((m) => [m.id, m.kind])).toEqual([
      ['best_reps', 'reps'], ['total_reps', 'reps'], ['max_added', 'weight'],
    ])
  })
  it('points at catalog keys that exist', () => {
    for (const m of [...metricsFor(false), ...metricsFor(true)]) {
      expect(i18n.exists(m.labelKey)).toBe(true)
      expect(i18n.exists(m.helpKey)).toBe(true)
    }
  })
  it('reads its own field', () => {
    expect(metricsFor(false)[2].value(pt({ volume: 42 }))).toBe(42)
  })
})

describe('seriesFor', () => {
  const [est, , vol] = metricsFor(false)
  it('drops null and zero values and keeps order', () => {
    const pts = [pt({ workout_id: 1, est_1rm: null }), pt({ workout_id: 2, est_1rm: 120 }), pt({ workout_id: 3, est_1rm: 0 }), pt({ workout_id: 4, est_1rm: 130 })]
    expect(seriesFor(pts, est).map((s) => [s.point.workout_id, s.value])).toEqual([[2, 120], [4, 130]])
  })
  it('drops max_added of 0 (none logged)', () => {
    const added = metricsFor(true)[2]
    expect(seriesFor([pt({ max_added: 0 }), pt({ max_added: 25 })], added)).toHaveLength(1)
  })
  it('tolerates a missing list', () => {
    expect(seriesFor(null, vol)).toEqual([])
    expect(seriesFor(undefined, vol)).toEqual([])
  })
})

describe('trend', () => {
  it('is null under two points', () => {
    expect(trend([])).toBeNull()
    expect(trend([{ value: 5 }])).toBeNull()
  })
  it('reports the delta and whole percent', () => {
    expect(trend([{ value: 100 }, { value: 105 }, { value: 112 }])).toEqual({ first: 100, last: 112, delta: 12, pct: 12 })
    expect(trend([{ value: 200 }, { value: 194 }])).toEqual({ first: 200, last: 194, delta: -6, pct: -3 })
  })
  it('rounds the percent', () => {
    expect(trend([{ value: 3 }, { value: 4 }])?.pct).toBe(33)
  })
  it('has no percent when first is not above zero', () => {
    expect(trend([{ value: 0 }, { value: 4 }])).toEqual({ first: 0, last: 4, delta: 4, pct: null })
  })
  it('reads 0 for no change', () => {
    expect(trend([{ value: 10 }, { value: 10 }])?.pct).toBe(0)
  })
})

describe('formatSets (en)', () => {
  it('writes weight × reps joined by a dot', () => {
    expect(formatSets([{ weight: 95, reps: 10 }, { weight: 105, reps: 8 }], 'lb', false)).toBe('95 × 10 · 105 × 8')
  })
  it('converts to kg', () => {
    expect(formatSets([{ weight: 100, reps: 5 }], 'kg', false)).toBe('45.4 × 5')
  })
  it('is empty with no sets', () => {
    expect(formatSets([], 'lb', false)).toBe('')
    expect(formatSets(undefined, 'lb', true)).toBe('')
  })
  it('lists bodyweight reps with a unit word', () => {
    expect(formatSets([{ weight: 0, reps: 12 }, { weight: 0, reps: 10 }, { weight: 0, reps: 8 }], 'lb', true)).toBe('12 · 10 · 8 reps')
  })
  it('uses the singular for a single rep', () => {
    expect(formatSets([{ weight: 0, reps: 1 }], 'lb', true)).toBe('1 rep')
  })
  it('shows added weight as +w × reps', () => {
    expect(formatSets([{ weight: 25, reps: 8 }, { weight: 0, reps: 10 }], 'lb', true)).toBe('+25 × 8 · 10 reps')
  })
})

describe('formatSets (es: decimal comma)', () => {
  beforeAll(() => i18n.changeLanguage('es'))
  afterAll(() => i18n.changeLanguage('en'))
  it('writes the weight in Spanish notation', () => {
    expect(formatSets([{ weight: 100, reps: 5 }, { weight: 102.5, reps: 3 }], 'lb', false)).toBe('100 × 5 · 102,5 × 3')
  })
  it('converts to kg with a comma', () => {
    expect(formatSets([{ weight: 100, reps: 5 }], 'kg', false)).toBe('45,4 × 5')
  })
  it('words the bodyweight list in Spanish', () => {
    expect(formatSets([{ weight: 0, reps: 12 }, { weight: 0, reps: 10 }], 'lb', true)).toBe('12 · 10 reps.')
    expect(formatSets([{ weight: 0, reps: 1 }], 'lb', true)).toBe('1 rep.')
  })
})

describe('defaultRange', () => {
  const counts = (a: number, b: number, c: number, d: number) => ({ '30': a, '90': b, '365': c, all: d })
  it('takes the smallest window with two workouts', () => {
    expect(defaultRange(counts(2, 5, 9, 20))).toBe('30')
    expect(defaultRange(counts(1, 2, 9, 20))).toBe('90')
    expect(defaultRange(counts(0, 1, 3, 20))).toBe('365')
    expect(defaultRange(counts(0, 0, 1, 4))).toBe('all')
  })
  it('falls back to all when nothing has two', () => {
    expect(defaultRange(counts(0, 0, 0, 1))).toBe('all')
    expect(defaultRange(undefined)).toBe('all')
  })
})
