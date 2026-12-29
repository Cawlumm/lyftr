import { daysAgoStr, dayToInstant, i18n, todayStr, type WeightLog } from '@lyftr/shared'
import { weekLine } from './weekLine'

beforeEach(async () => {
  await i18n.changeLanguage('en')
  jest.useFakeTimers().setSystemTime(new Date(2026, 6, 15, 9, 30))
})

afterEach(() => { jest.useRealTimers() })

const weighIns = (previous: number, current: number): WeightLog[] => {
  const weekAgo = daysAgoStr(7)
  const today = todayStr()
  return [
    { id: 1, weight: previous, logged_on: weekAgo, logged_at: dayToInstant(weekAgo) },
    { id: 2, weight: current, logged_on: today, logged_at: dayToInstant(today) },
  ]
}

describe('weekLine', () => {
  it('gives no sentence when there are no weigh-ins', () => {
    expect(weekLine([], 'lbs', i18n.t)).toBeNull()
  })

  it('gives no sentence when the unit is not known yet', () => {
    expect(weekLine(weighIns(190, 180), '', i18n.t)).toBeNull()
  })

  it.each([
    ['lbs', 180, 'About 10 lb less than a week ago'],
    ['lbs', 200, 'About 10 lb more than a week ago'],
    ['lbs', 190, 'About the same as a week ago'],
    ['kg', 180, 'About 4.5 kg less than a week ago'],
    ['kg', 200, 'About 4.5 kg more than a week ago'],
    ['kg', 190, 'About the same as a week ago'],
  ] as const)('in %s, with a latest weight of %i lb, says %s', (unit, current, sentence) => {
    expect(weekLine(weighIns(190, current), unit, i18n.t)).toBe(sentence)
  })
})
