import type { Trained } from '@lyftr/shared/src/pro/types'
import { sessionDaysThisWeek, weeksInARow } from './data'

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) }))
jest.mock('../../shop', () => ({ shopOwner: () => 'u@s' }))

// Sunday 2027-03-21, 20:30 in New York: already Monday the 22nd by UTC.
const sunday = { started_at: '2027-03-22T00:30:00.000Z', tz_offset_minutes: -240, exercises: [] } as unknown as Trained
const states = { pushups: { goal: 'pushups' as const, began: '2027-03-15', start: 1, moves: [], sessions: [{ started_at: sunday.started_at, step: 1 }] } }
const data = (today: string) => ({ states: states as never, workouts: [sunday], today })

it('counts a Sunday evening west of Greenwich in the week it was trained', () => {
  expect(sessionDaysThisWeek(data('2027-03-21'))).toEqual(['2027-03-21'])
  expect(sessionDaysThisWeek(data('2027-03-22'))).toEqual([])
  // The week of the 15th had it: a row of one, which the new week does not break yet.
  expect(weeksInARow(data('2027-03-22'))).toBe(1)
  // Two weeks on, the week of the 22nd was empty. Counted by the UTC day it would still stand.
  expect(weeksInARow(data('2027-03-29'))).toBe(0)
})
