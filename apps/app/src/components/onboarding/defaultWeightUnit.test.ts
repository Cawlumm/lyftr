import { defaultWeightUnit } from './defaultWeightUnit'

describe('defaultWeightUnit', () => {
  it('metric regions get kg', () => {
    expect(defaultWeightUnit({ measurementSystem: 'metric' })).toBe('kg')
  })
  it('us, uk, null, missing and no locale get lbs', () => {
    expect(defaultWeightUnit({ measurementSystem: 'us' })).toBe('lbs')
    expect(defaultWeightUnit({ measurementSystem: 'uk' })).toBe('lbs')
    expect(defaultWeightUnit({ measurementSystem: null })).toBe('lbs')
    expect(defaultWeightUnit({})).toBe('lbs')
    expect(defaultWeightUnit(undefined)).toBe('lbs')
  })
})
