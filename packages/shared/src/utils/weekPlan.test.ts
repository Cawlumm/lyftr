import { addDays, weekdayOf } from './dateUtils'
import { nextWorkoutDay, plannedDaysThisWeek, suggestNextDay, weekStartOf } from './weekPlan'

const MON = '2026-12-21'
const follow = (perWeek: number, from: string, n: number) => {
  const days = [from]
  while (days.length < n) days.push(suggestNextDay(perWeek, days[days.length - 1]))
  return days
}

describe('suggestNextDay', () => {
  it('leaves a rest day between two sessions at three a week', () => {
    expect(suggestNextDay(3, MON)).toBe('2026-12-23')
  })

  it.each([1, 2, 3, 4, 5, 6, 7])('%i a week, followed from a Monday, is that many every week', (n) => {
    const days = follow(n, MON, n * 4 + 1)
    for (let week = 0; week < 4; week++) {
      const monday = addDays(MON, week * 7)
      expect(days.filter((d) => d >= monday && d < addDays(monday, 7))).toHaveLength(n)
    }
  })

  it('from any weekday is always later, within a week, and never back to back up to three a week', () => {
    for (let n = 1; n <= 7; n++) {
      for (let i = 0; i < 7; i++) {
        const day = addDays(MON, i)
        const next = suggestNextDay(n, day)
        expect(next > day && next <= addDays(day, 7)).toBe(true)
        if (n <= 3) expect(next > addDays(day, 1)).toBe(true)
      }
    }
  })

  it('treats an unanswered number of days as three, as the starter plan does', () => {
    for (const none of [0, null, undefined]) expect(suggestNextDay(none, MON)).toBe(suggestNextDay(3, MON))
  })

  it('counts calendar days across a clock change, a month end and a leap day', () => {
    // Clocks change on 2026-11-01 in New York and on 2026-03-29 in Berlin.
    expect(suggestNextDay(3, '2026-10-31')).toBe('2026-11-02')
    expect(suggestNextDay(3, '2026-03-28')).toBe('2026-03-30')
    expect(suggestNextDay(3, '2028-02-28')).toBe('2028-03-01')
  })

  it('has no answer for a day that is not one', () => {
    expect(suggestNextDay(3, '')).toBe('')
  })
})

describe('the rest of the week', () => {
  it('plans Wednesday and Friday after a Monday', () => {
    expect(plannedDaysThisWeek({ daysPerWeek: 3, trained: [MON], today: MON })).toEqual(['2026-12-23', '2026-12-25'])
  })

  it('starts today when nothing was done yet', () => {
    expect(plannedDaysThisWeek({ daysPerWeek: 3, trained: [], today: '2026-12-22' })).toEqual(['2026-12-22', '2026-12-24', '2026-12-26'])
    expect(nextWorkoutDay({ daysPerWeek: 3, trained: [], today: '2026-12-22' })).toBe('2026-12-22')
  })

  it('moves a missed day to today rather than showing one in the past', () => {
    expect(nextWorkoutDay({ daysPerWeek: 3, trained: ['2026-12-10'], today: MON })).toBe(MON)
    expect(plannedDaysThisWeek({ daysPerWeek: 3, trained: [MON], today: '2026-12-26' })).toEqual(['2026-12-26'])
  })

  it('is over once the number is met, and the next one is on Monday', () => {
    const week = { daysPerWeek: 2, trained: [MON, '2026-12-22'], today: '2026-12-22' }
    expect(plannedDaysThisWeek(week)).toEqual([])
    expect(nextWorkoutDay(week)).toBe('2026-12-28')
  })

  it('never plans past Sunday', () => {
    for (let n = 1; n <= 7; n++) {
      for (let i = 0; i < 7; i++) {
        const today = addDays(MON, i)
        const days = plannedDaysThisWeek({ daysPerWeek: n, trained: [], today })
        expect(days.every((d) => d >= today && weekStartOf(d) === MON)).toBe(true)
      }
    }
  })
})

it('a week starts on Monday, Sunday included', () => {
  expect(weekStartOf('2026-12-27')).toBe(MON)
  expect(weekdayOf(weekStartOf('2027-01-01'))).toBe(1)
})
