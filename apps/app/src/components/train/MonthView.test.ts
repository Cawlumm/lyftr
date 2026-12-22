import { monthWeeks } from './MonthView'

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

it('every week has seven places, and a day stands under its own weekday, Monday first', () => {
  for (const month of ['2026-12', '2026-02', '2027-01', '2026-08']) {
    const weeks = monthWeeks(month)
    for (const week of weeks) {
      expect(week).toHaveLength(7)
      week.forEach((day, i) => { if (day) expect(new Date(`${day}T12:00:00`).getDay()).toBe((i + 1) % 7) })
    }
    const days = weeks.flat().filter(Boolean)
    expect(days[0]).toBe(`${month}-01`)
    expect(days).toHaveLength(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate())
  }
})
