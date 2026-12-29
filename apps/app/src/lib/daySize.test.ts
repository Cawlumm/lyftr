import { i18n } from '@lyftr/shared'
import { daySize, namedDay, numberedDay } from './daySize'

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('numberedDay', () => {
  it('day 2 is "Day 2"', () => {
    expect(numberedDay(i18n.t, 2)).toBe('Day 2')
  })
})

describe('namedDay', () => {
  it('with a name gives "Day 1: Full body A"', () => {
    expect(namedDay(i18n.t, 1, 'Full body A')).toBe('Day 1: Full body A')
  })

  it('no name gives "Day 1"', () => {
    expect(namedDay(i18n.t, 1)).toBe('Day 1')
  })

  it('null gives "Day 1"', () => {
    expect(namedDay(i18n.t, 1, null)).toBe('Day 1')
  })

  it('only spaces gives "Day 1"', () => {
    expect(namedDay(i18n.t, 1, '   ')).toBe('Day 1')
  })

  it('a day called "Day 1" gives "Day 1", not "Day 1: Day 1"', () => {
    expect(namedDay(i18n.t, 1, 'Day 1')).toBe('Day 1')
  })
})

describe('daySize', () => {
  it('one exercise says "1 exercise"', () => {
    const day: any = { order_index: 0, is_rest_day: false, exercises: [{ exercise_id: 1, exercise: {}, sets: [] }] }
    expect(daySize(i18n.t, day)).toContain('1 exercise')
  })

  it('several exercises say "exercises"', () => {
    const day: any = { order_index: 0, is_rest_day: false, exercises: [
      { exercise_id: 1, exercise: {}, sets: [] },
      { exercise_id: 2, exercise: {}, sets: [] },
    ] }
    expect(daySize(i18n.t, day)).toContain('2 exercises')
  })

  it('a day without an exercises list does not crash', () => {
    const day: any = { order_index: 0, is_rest_day: false }
    expect(() => daySize(i18n.t, day)).not.toThrow()
  })
})
