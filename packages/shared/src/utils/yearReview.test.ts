import { recapYearFor, volumeComparison, timeOfDay, busiestMonth, favouriteWeekday, recapName, countsReps, usualHour } from './yearReview'

describe('recapYearFor', () => {
  it('Dec 1 recaps this year with the banner', () => {
    expect(recapYearFor('2026-12-01')).toEqual({ year: 2026, showBanner: true })
    expect(recapYearFor('2026-12-31')).toEqual({ year: 2026, showBanner: true })
  })
  it('January recaps last year with the banner', () => {
    expect(recapYearFor('2027-01-01')).toEqual({ year: 2026, showBanner: true })
    expect(recapYearFor('2027-01-31')).toEqual({ year: 2026, showBanner: true })
  })
  it('Feb 1 through Nov 30 keeps last year but drops the banner', () => {
    expect(recapYearFor('2027-02-01')).toEqual({ year: 2026, showBanner: false })
    expect(recapYearFor('2026-11-30')).toEqual({ year: 2025, showBanner: false })
  })
})

describe('volumeComparison', () => {
  it('is null below one car', () => {
    expect(volumeComparison(0)).toBeNull()
    expect(volumeComparison(3999)).toBeNull()
  })
  it('picks the largest object the total reaches', () => {
    expect(volumeComparison(4000)).toEqual({ key: 'car', count: 1 })
    expect(volumeComparison(24999)).toEqual({ key: 'car', count: 6 })
    expect(volumeComparison(25000)).toEqual({ key: 'bus', count: 1 })
    expect(volumeComparison(329999)).toEqual({ key: 'bus', count: 13 })
    expect(volumeComparison(330000)).toEqual({ key: 'whale', count: 1 })
    expect(volumeComparison(400000)).toEqual({ key: 'jet', count: 1 })
  })
  it('rounds the count to an integer', () => {
    expect(volumeComparison(1284500)).toEqual({ key: 'jet', count: 3 })
  })
})

describe('timeOfDay', () => {
  const at = (h: number, n = 5) => Object.assign(new Array(24).fill(0), { [h]: n })
  it('buckets by hour edges', () => {
    expect(timeOfDay(at(5))).toBe('morning')
    expect(timeOfDay(at(11))).toBe('morning')
    expect(timeOfDay(at(12))).toBe('midday')
    expect(timeOfDay(at(15))).toBe('midday')
    expect(timeOfDay(at(16))).toBe('evening')
    expect(timeOfDay(at(21))).toBe('evening')
    expect(timeOfDay(at(22))).toBe('night')
  })
  it('wraps night across midnight', () => {
    expect(timeOfDay(at(0))).toBe('night')
    expect(timeOfDay(at(4))).toBe('night')
    const h = new Array(24).fill(0)
    h[23] = 2
    h[1] = 2
    h[8] = 3
    expect(timeOfDay(h)).toBe('night')
  })
  it('is null with no workouts', () => {
    expect(timeOfDay(new Array(24).fill(0))).toBeNull()
    expect(timeOfDay([])).toBeNull()
  })
})

describe('busiestMonth / favouriteWeekday', () => {
  it('returns the peak index, earliest on a tie', () => {
    expect(busiestMonth([{ workouts: 1 }, { workouts: 9 }, { workouts: 9 }])).toBe(1)
    expect(favouriteWeekday([34, 22, 28, 20, 18, 14, 6])).toBe(0)
    expect(favouriteWeekday([1, 2, 7, 7, 0, 0, 0])).toBe(2)
  })
  it('is null when empty', () => {
    expect(busiestMonth([])).toBeNull()
    expect(busiestMonth([{ workouts: 0 }])).toBeNull()
    expect(favouriteWeekday([0, 0, 0, 0, 0, 0, 0])).toBeNull()
  })
})

describe('recapName', () => {
  it('greets by the first word', () => {
    expect(recapName('Alex Smith')).toBe('Alex')
    expect(recapName('  Sam  ')).toBe('Sam')
  })
  it('cuts one very long word to fit', () => {
    expect(recapName('Wolfeschlegelsteinhausenbergerdorff')).toBe('Wolfeschleg…')
  })
  it('is null with no name', () => {
    expect(recapName('')).toBeNull()
    expect(recapName('   ')).toBeNull()
    expect(recapName(null)).toBeNull()
  })
})

describe('countsReps', () => {
  it('counts reps only when nothing was weighed', () => {
    expect(countsReps({ volume_lbs: 0, reps: 360 })).toBe(true)
    expect(countsReps({ volume_lbs: 500, reps: 360 })).toBe(false)
    expect(countsReps({ volume_lbs: 0, reps: 0 })).toBe(false)
  })
})

describe('usualHour', () => {
  const at = (pairs: Array<[number, number]>) => {
    const h = Array(24).fill(0)
    pairs.forEach(([hour, n]) => { h[hour] = n })
    return h
  }
  it('is the peak hour inside the winning bucket', () => {
    // 22:00 is the busiest single hour, but mornings win as a bucket.
    const h = at([[22, 3], [6, 1], [7, 1], [8, 1], [9, 1]])
    expect(timeOfDay(h)).toBe('morning')
    expect(usualHour(h)).toBe(6)
  })
  it('never names an hour from another bucket', () => {
    const h = at([[4, 4], [5, 4], [10, 1], [12, 2]])
    expect(timeOfDay(h)).toBe('morning')
    expect(usualHour(h)).toBe(5)
  })
  it('is null with no workouts', () => {
    expect(usualHour(Array(24).fill(0))).toBeNull()
  })
})
