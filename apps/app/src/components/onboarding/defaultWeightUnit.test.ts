import { defaultWeightUnit } from './defaultWeightUnit'

// What expo-localization gives on the web: never a measurement system, a region only from the tag.
const browser = (languageTag: string) => ({ measurementSystem: null, regionCode: languageTag.split('-')[1] ?? null, languageTag })

describe('defaultWeightUnit', () => {
  it('a phone that knows its system: only the US one is pounds', () => {
    expect(defaultWeightUnit({ measurementSystem: 'us', regionCode: 'US' })).toBe('lbs')
    expect(defaultWeightUnit({ measurementSystem: 'metric', regionCode: 'US' })).toBe('kg')
    expect(defaultWeightUnit({ measurementSystem: 'uk', regionCode: 'GB' })).toBe('kg')
  })

  it.each([['de-DE', 'kg'], ['en-GB', 'kg'], ['es-MX', 'kg'], ['en-US', 'lbs'], ['es-US', 'lbs']])('a browser set to %s gets %s', (tag, unit) => {
    expect(defaultWeightUnit(browser(tag))).toBe(unit)
  })

  it('a tag with no region goes by the language', () => {
    expect(defaultWeightUnit(browser('de'))).toBe('kg')
    expect(defaultWeightUnit(browser('en'))).toBe('lbs')
  })

  it('knowing nothing is pounds, the account default', () => {
    expect(defaultWeightUnit({ measurementSystem: null, languageTag: 'not a tag' })).toBe('lbs')
    expect(defaultWeightUnit({})).toBe('lbs')
    expect(defaultWeightUnit(undefined)).toBe('lbs')
  })
})
