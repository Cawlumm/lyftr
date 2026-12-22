import { bodyweightStep } from './number'

describe('bodyweightStep', () => {
  it('is two tenths of a pound and one of a kilo', () => {
    expect(bodyweightStep('lbs', [182.4, 183])).toBe(0.2)
    expect(bodyweightStep('lbs')).toBe(0.2)
    expect(bodyweightStep('kg', [182.4])).toBe(0.1)
  })

  it('is one tenth for a scale that has read an odd one in the last ten', () => {
    expect(bodyweightStep('lbs', [182.4, 182.7])).toBe(0.1)
    expect(bodyweightStep('lbs', [...Array(10).fill(182.4), 182.7])).toBe(0.2)
  })
})
