import { i18n } from '../i18n'
import {
  TRACKING_TYPES, trackingTypeOf, setInputs, countsForWeightStats, isSetLogged, formatSet, paceLabel,
} from './trackingType'

const t = (k: string) => (k === 'weight.bodyweightShort' ? 'BW' : k)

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
    expect(formatSet(set, { unit: 'lbs', t: tt })).toBe('40 lbs × 10')
    expect(formatSet(set, { unit: 'lbs', t: tt, markWarmup: true })).toBe('W · 40 lbs × 10')
    expect(formatSet({ ...set, is_warmup: false }, { unit: 'lbs', t: tt, markWarmup: true })).toBe('40 lbs × 10')
    expect(formatSet({ is_warmup: true }, { unit: 'lbs', t: tt, markWarmup: true })).toBe('W · —')
  })

  it('formatSet reads the set, not the type', () => {
    expect(formatSet({ distance: 5200, duration: 1500 }, { unit: 'kg', t })).toBe('5.2 km · 25:00')
    expect(formatSet({ distance: 5000 }, { unit: 'kg', t })).toBe('5 km')
    expect(formatSet({ weight: 44.1, duration: 60 }, { unit: 'lbs', t })).toBe('44.1 lbs · 1:00')
    expect(formatSet({ duration: 60 }, { unit: 'kg', t })).toBe('1:00')
    expect(formatSet({ reps: 8, weight: 60 }, { unit: 'lbs', t })).toBe('60 lbs × 8')
    expect(formatSet({ reps: 8, weight: 0 }, { unit: 'lbs', t })).toBe('8 × BW')
    expect(formatSet({ reps: 0, weight: 0 }, { unit: 'lbs', t })).toBe('—')
    expect(formatSet({}, { unit: 'kg', t })).toBe('—')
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
})

describe('paceLabel', () => {
  it('is per km or per mi, and empty without both', () => {
    expect(paceLabel(5000, 1560, 'kg')).toBe('5:12 /km')
    expect(paceLabel(1609.344, 600, 'lbs')).toBe('10:00 /mi')
    expect(paceLabel(0, 600, 'kg')).toBe('')
    expect(paceLabel(5000, 0, 'kg')).toBe('')
  })
})
