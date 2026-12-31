import { dateToDay, daysAgoStr, i18n } from '@lyftr/shared'
import { weighInDay, weighInTime } from './weighIn'

jest.mock('./lyftr', () => ({ client: {} }))

beforeEach(async () => {
  await i18n.changeLanguage('en')
  jest.useFakeTimers().setSystemTime(new Date(2026, 6, 15, 9, 30))
})

afterEach(() => { jest.useRealTimers() })

describe('weighInDay', () => {
  it.each([
    [0, 'Today'],
    [1, 'Yesterday'],
    [2, 'Monday'],
    [6, 'Thursday'],
    [7, 'July 8'],
  ])('names a day %i days ago as %s', (ago, label) => {
    expect(weighInDay(daysAgoStr(ago))).toBe(label)
  })

  it('includes the year for a day last year', () => {
    const lastYear = new Date()
    lastYear.setFullYear(lastYear.getFullYear() - 1)
    expect(weighInDay(dateToDay(lastYear))).toBe('Jul 15, 2025')
  })
})

describe('weighInTime', () => {
  it('returns a normal time', () => {
    const at = new Date()
    expect(weighInTime(at.toISOString())).toEqual(at)
  })

  it('returns null for exactly local noon', () => {
    const at = new Date()
    at.setHours(12, 0, 0, 0)
    expect(weighInTime(at.toISOString())).toBeNull()
  })

  it('returns the time one minute after local noon', () => {
    const at = new Date()
    at.setHours(12, 1, 0, 0)
    expect(weighInTime(at.toISOString())).toEqual(at)
  })

  it('returns null for an invalid date', () => {
    expect(weighInTime('not a date')).toBeNull()
  })
})
