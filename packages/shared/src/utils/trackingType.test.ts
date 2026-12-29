import { i18n } from '../i18n'
import {
  TRACKING_TYPES, trackingTypeOf, setInputs, countsForWeightStats, isSetLogged, formatSet, formatTarget, needsWeight, paceLabel, bestSet, summarizeSets,
} from './trackingType'

const t = (k: string, o?: Record<string, unknown>) => (k === 'common.count.reps' ? `${o?.count} reps` : k === 'common.duration.seconds' ? `${o?.value}s` : k)

describe('trackingTypeOf', () => {
  it('trackingTypeOf falls back to weight_reps for missing and unknown', () => {
    expect(trackingTypeOf(undefined)).toBe('weight_reps')
    expect(trackingTypeOf(null)).toBe('weight_reps')
    expect(trackingTypeOf({})).toBe('weight_reps')
    expect(trackingTypeOf({ tracking_type: 'swimming' })).toBe('weight_reps')
    expect(trackingTypeOf({ tracking_type: 'time' })).toBe('time')
  })
})

describe('setInputs', () => {
  it('setInputs covers every type', () => {
    expect(TRACKING_TYPES).toHaveLength(5)
    for (const type of TRACKING_TYPES) {
      const i = setInputs(type)
      expect(i).toBeDefined()
      expect(Object.values(i).some(Boolean)).toBe(true)
    }
    expect(setInputs('distance_time')).toEqual({ weight: false, reps: false, duration: true, distance: true })
    expect(setInputs('time_weight')).toEqual({ weight: true, reps: false, duration: true, distance: false })
  })
})

describe('countsForWeightStats', () => {
  it('countsForWeightStats: reps 0 never counts, warm-up never counts', () => {
    expect(countsForWeightStats({ reps: 8, weight: 60 })).toBe(true)
    expect(countsForWeightStats({ reps: 0, weight: 45, duration: 60 })).toBe(false)
    expect(countsForWeightStats({ reps: 8, weight: 60, is_warmup: true })).toBe(false)
    expect(countsForWeightStats({})).toBe(false)
  })
})

describe('isSetLogged', () => {
  it('isSetLogged per type', () => {
    expect(isSetLogged({ reps: 1 }, 'weight_reps')).toBe(true)
    expect(isSetLogged({ reps: 0, weight: 50 }, 'weight_reps')).toBe(false)
    expect(isSetLogged({ reps: 5 }, 'reps')).toBe(true)
    expect(isSetLogged({ reps: 0 }, 'reps')).toBe(false)
    expect(isSetLogged({ duration: 30 }, 'time')).toBe(true)
    expect(isSetLogged({ distance: 500 }, 'time')).toBe(false)
    expect(isSetLogged({ duration: 30 }, 'time_weight')).toBe(true)
    expect(isSetLogged({ weight: 20 }, 'time_weight')).toBe(false)
    expect(isSetLogged({ duration: 600 }, 'distance_time')).toBe(true)
    expect(isSetLogged({ distance: 5000 }, 'distance_time')).toBe(true)
    expect(isSetLogged({}, 'distance_time')).toBe(false)
  })
})

describe('formatSet', () => {
  afterEach(async () => { await i18n.changeLanguage('en') })

  it('formatSet marks a warm-up only when asked', () => {
    const tt = (k: string) => (k === 'workouts.set.warmupShort' ? 'W' : t(k))
    const set = { reps: 10, weight: 40, is_warmup: true }
    expect(formatSet(set, { unit: 'lbs', t: tt })).toBe('40 lb × 10')
    expect(formatSet(set, { unit: 'lbs', t: tt, markWarmup: true })).toBe('W · 40 lb × 10')
    expect(formatSet({ ...set, is_warmup: false }, { unit: 'lbs', t: tt, markWarmup: true })).toBe('40 lb × 10')
    expect(formatSet({ is_warmup: true }, { unit: 'lbs', t: tt, markWarmup: true })).toBe('W · —')
  })

  it('formatSet reads the set, not the type', () => {
    expect(formatSet({ distance: 5200, duration: 1500 }, { unit: 'kg', t })).toBe('5.2 km · 25:00')
    expect(formatSet({ distance: 5000 }, { unit: 'kg', t })).toBe('5 km')
    expect(formatSet({ weight: 44.1, duration: 60 }, { unit: 'lbs', t })).toBe('44.1 lb · 1:00')
    expect(formatSet({ duration: 60 }, { unit: 'kg', t })).toBe('1:00')
    expect(formatSet({ reps: 8, weight: 60 }, { unit: 'lbs', t })).toBe('60 lb × 8')
    expect(formatSet({ reps: 8, weight: 0 }, { unit: 'lbs', t })).toBe('8 reps')
    expect(formatSet({ reps: 0, weight: 0 }, { unit: 'lbs', t })).toBe('—')
    expect(formatSet({}, { unit: 'kg', t })).toBe('—')
  })

  it('formatTarget: no weight is not bodyweight, and a hold is in seconds', () => {
    const o = { unit: 'lbs', t }
    expect(formatTarget({ target_reps: 10, target_weight: 0 }, o)).toBe('10 reps')
    expect(formatTarget({ target_reps: 10, target_weight: 50 }, o)).toBe('50 lb × 10')
    expect(formatTarget({ target_reps: 0, target_weight: 0, target_duration: 20 }, o)).toBe('20s')
    expect(formatTarget({ target_reps: 0, target_weight: 25, target_duration: 45 }, o)).toBe('25 lb · 45s')
    expect(formatTarget({ target_duration: 1500, target_distance: 5000 }, { unit: 'kg', t })).toBe('5 km · 25:00')
    expect(formatTarget({ target_reps: 0, target_weight: 50 }, o)).toBe('50 lb')
    expect(formatTarget({}, o)).toBe('—')
  })

  it('formatSet uses the reader notation (es: decimal comma)', async () => {
    await i18n.changeLanguage('es')
    expect(formatSet({ distance: 5200, duration: 1500 }, { unit: 'kg', t })).toBe('5,2 km · 25:00')
  })

  it('formatSet shows an hour or more as h:mm:ss', () => {
    expect(formatSet({ duration: 3600 }, { unit: 'kg', t })).toBe('1:00:00')
    expect(formatSet({ distance: 30000, duration: 14700 }, { unit: 'kg', t })).toBe('30 km · 4:05:00')
  })

  it('formatSet shows miles for lbs', () => {
    expect(formatSet({ distance: 1609.344 }, { unit: 'lbs', t })).toBe('1 mi')
  })

  it('formatSet uses an explicit distance unit over the weight pairing', () => {
    expect(formatSet({ distance: 5000 }, { unit: 'kg', distanceUnit: 'mi', t })).toBe('3.11 mi')
    expect(formatSet({ distance: 1609.344 }, { unit: 'lbs', distanceUnit: 'km', t })).toBe('1.61 km')
    expect(paceLabel(5000, 1560, 'mi')).toBe('8:22 /mi')
  })
})

describe('paceLabel', () => {
  it('is per km or per mi, and empty without both', () => {
    expect(paceLabel(5000, 1560, 'kg')).toBe('5:12 /km')
    expect(paceLabel(1609.344, 600, 'lbs')).toBe('10:00 /mi')
    expect(paceLabel(0, 600, 'kg')).toBe('')
    expect(paceLabel(5000, 0, 'kg')).toBe('')
  })
})

describe('bestSet and summarizeSets (en-US)', () => {
  const tr = (k: string, o?: Record<string, unknown>) =>
    k === 'home.lastWorkout.setsBest' ? `${o?.count} sets · best ${o?.best}` : t(k, o)
  const opts = { unit: 'lb', t: tr }
  const run = (distance: number, duration: number) => ({ distance, duration, reps: 0, weight: 0 })

  it('picks the heaviest strength set, then the most reps, and ignores warm-ups', () => {
    const sets = [{ weight: 300, reps: 1, is_warmup: true }, { weight: 185, reps: 8 }, { weight: 205, reps: 5 }, { weight: 205, reps: 6 }]
    expect(bestSet(sets, 'weight_reps')).toEqual({ weight: 205, reps: 6 })
    expect(summarizeSets(sets, 'weight_reps', opts)).toBe('3 sets · best 205 lb × 6')
  })

  it('shows reps alone for a set without a weight and a lone set without a count', () => {
    expect(summarizeSets([{ weight: 0, reps: 12 }], 'reps', opts)).toBe('12 reps')
  })

  it('adds cardio up instead of repeating the first set', () => {
    const sets = [run(5000, 900), run(5000, 900)]
    expect(summarizeSets(sets, 'distance_time', opts)).toBe('6.21 mi · 30:00')
    expect(bestSet([run(1000, 600), run(3000, 400)], 'distance_time')).toEqual(run(3000, 400))
  })

  it('takes the longest timed set', () => {
    const sets = [{ duration: 30 }, { duration: 60 }, { duration: 45 }]
    expect(bestSet(sets, 'time')).toEqual({ duration: 60 })
    expect(summarizeSets(sets, 'time', opts)).toBe('3 sets · best 1:00')
  })

  it('shows what a set holds after the type changed, never a bare BW', () => {
    const sets = [run(5000, 900)]
    expect(summarizeSets(sets, 'weight_reps', opts)).toBe('3.11 mi · 15:00')
  })

  it('prefers the exercise kind when sets of two kinds exist', () => {
    const sets = [run(5000, 900), { weight: 100, reps: 5 }]
    expect(summarizeSets(sets, 'weight_reps', opts)).toBe('100 lb × 5')
  })

  it('is empty with no working set', () => {
    expect(summarizeSets([], 'weight_reps', opts)).toBe('')
    expect(summarizeSets([{ weight: 50, reps: 5, is_warmup: true }], 'weight_reps', opts)).toBe('')
    expect(bestSet(undefined, 'time')).toBeNull()
  })
})

describe('summarizeSets (es)', () => {
  it('says it is the best set, in Spanish, through the real catalog', async () => {
    await i18n.changeLanguage('es')
    try {
      const sets = [{ weight: 205, reps: 6 }, { weight: 185, reps: 8 }, { weight: 185, reps: 8 }]
      expect(summarizeSets(sets, 'weight_reps', { unit: 'lb', t: i18n.t.bind(i18n) })).toBe('3 series · mejor 205 lb × 6')
    } finally {
      await i18n.changeLanguage('en')
    }
  })
})

it('needsWeight is for loaded exercises: a floor exercise typed weight_reps may stay empty', () => {
  expect(needsWeight({ tracking_type: 'weight_reps', equipment: 'machine' })).toBe(true)
  expect(needsWeight({ equipment: 'barbell' })).toBe(true)
  expect(needsWeight({ tracking_type: 'weight_reps', equipment: 'body-only' })).toBe(false)
  expect(needsWeight({ tracking_type: 'reps', equipment: 'dumbbell' })).toBe(false)
})

test('a set is written in lb, never lbs', () => {
  expect(formatSet({ weight: 180, reps: 5 }, { unit: 'lbs', t: (k: string) => k })).toBe('180 lb × 5')
})
