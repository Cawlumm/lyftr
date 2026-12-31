import { metersToDisplay, displayToMeters, distanceUnitLabel, distanceUnitOf, defaultDistanceUnit, distanceUnitFromSettings, formatDistance, parseDistanceInput } from './distance'

describe('distance', () => {
  it('metersToDisplay/displayToMeters round-trip km and mi', () => {
    expect(metersToDisplay(5000, 'km')).toBe(5)
    expect(metersToDisplay(5000, 'kg')).toBe(5)
    expect(metersToDisplay(1609.344, 'mi')).toBeCloseTo(1, 10)
    expect(metersToDisplay(1609.344, 'lbs')).toBeCloseTo(1, 10)
    for (const unit of ['km', 'mi', 'kg', 'lbs']) {
      expect(displayToMeters(metersToDisplay(12345, unit), unit)).toBeCloseTo(12345, 6)
    }
    expect(displayToMeters(1, 'mi')).toBe(1609.344)
    expect(displayToMeters(1, 'lbs')).toBe(1609.344)
  })

  it('an explicit km/mi wins over the weight pairing', () => {
    expect(distanceUnitOf('km')).toBe('km')
    expect(distanceUnitOf('mi')).toBe('mi')
    expect(distanceUnitLabel('km')).toBe('km')
    expect(distanceUnitLabel('mi')).toBe('mi')
    expect(formatDistance(5000, 'mi')).toBe('3.11 mi')
    expect(formatDistance(1609.344, 'km')).toBe('1.61 km')
    expect(parseDistanceInput('1', 'mi')).toBe(1609.344)
    expect(parseDistanceInput('5', 'km')).toBe(5000)
  })

  it('a missing distance unit follows the weight pairing', () => {
    expect(defaultDistanceUnit('kg')).toBe('km')
    expect(defaultDistanceUnit('lbs')).toBe('mi')
    expect(distanceUnitOf('kg')).toBe('km')
    expect(distanceUnitOf('lbs')).toBe('mi')
    expect(distanceUnitOf('lb')).toBe('mi')
    expect(distanceUnitOf(undefined)).toBe('mi')
    expect(distanceUnitLabel('kg')).toBe('km')
    expect(distanceUnitLabel('lbs')).toBe('mi')
    expect(distanceUnitLabel('lb')).toBe('mi')
    expect(distanceUnitFromSettings({ distance_unit: 'mi', weight_unit: 'kg' })).toBe('mi')
    expect(distanceUnitFromSettings({ weight_unit: 'kg' })).toBe('km')
  })

  it('an unknown unit shows no distance unit', () => {
    expect(distanceUnitOf('')).toBe('')
    expect(defaultDistanceUnit('')).toBe('')
    expect(distanceUnitLabel('')).toBe('')
    expect(formatDistance(5000, '')).toBe('')
  })

  it('formatDistance shows at most two decimals', () => {
    expect(formatDistance(5234, 'km')).toBe('5.23 km')
    expect(formatDistance(5000, 'km')).toBe('5 km')
  })

  it('parseDistanceInput reads typed text (comma decimal, Arabic-Indic digits)', () => {
    expect(parseDistanceInput('5,2', 'km')).toBe(5200)
    expect(parseDistanceInput('٥', 'km')).toBe(5000)
    expect(parseDistanceInput('', 'km')).toBe(0)
  })

  it('parseDistanceInput stops at the server bound', () => {
    expect(parseDistanceInput('999999', 'km')).toBe(1000000)
    expect(parseDistanceInput('999999', 'mi')).toBe(1000000)
    expect(parseDistanceInput('999999', 'lbs')).toBe(1000000)
  })
})
