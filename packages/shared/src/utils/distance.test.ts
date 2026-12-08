import { metersToDisplay, displayToMeters, distanceUnitLabel, formatDistance, parseDistanceInput } from './distance'

describe('distance', () => {
  it('metersToDisplay/displayToMeters round-trip km and mi', () => {
    expect(metersToDisplay(5000, 'kg')).toBe(5)
    expect(metersToDisplay(1609.344, 'lbs')).toBeCloseTo(1, 10)
    for (const unit of ['kg', 'lbs']) {
      expect(displayToMeters(metersToDisplay(12345, unit), unit)).toBeCloseTo(12345, 6)
    }
    expect(displayToMeters(1, 'lbs')).toBe(1609.344)
  })

  it('the unit follows the weight unit', () => {
    expect(distanceUnitLabel('kg')).toBe('km')
    expect(distanceUnitLabel('lbs')).toBe('mi')
    expect(distanceUnitLabel('lb')).toBe('mi')
  })

  it('formatDistance shows at most two decimals', () => {
    expect(formatDistance(5234, 'kg')).toBe('5.23 km')
    expect(formatDistance(5000, 'kg')).toBe('5 km')
  })

  it('parseDistanceInput reads typed text (comma decimal, Arabic-Indic digits)', () => {
    expect(parseDistanceInput('5,2', 'kg')).toBe(5200)
    expect(parseDistanceInput('٥', 'kg')).toBe(5000)
    expect(parseDistanceInput('', 'kg')).toBe(0)
  })

  it('parseDistanceInput stops at the server bound', () => {
    expect(parseDistanceInput('999999', 'kg')).toBe(1000000)
    expect(parseDistanceInput('999999', 'lbs')).toBe(1000000)
  })
})
