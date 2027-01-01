import { utcOffsetMinutes } from '@lyftr/shared'
import * as rules from '@lyftr/shared/src/pro/goals/next'
import { planReminders } from './reminder'

jest.mock('@lyftr/shared/src/pro/goals/next', () => {
  const real = jest.requireActual('@lyftr/shared/src/pro/goals/next')
  return { ...real, nextFor: jest.fn(real.nextFor) }
})

it('tells the rules the offset beside the instant, so rest holds after a flight', () => {
  planReminders({
    state: { goal: 'pushups', began: '2027-03-22', start: 1, moves: [], sessions: [] }, workouts: [], moveOf: () => undefined, others: [], on: true,
    time: '08:00', now: { day: '2027-03-22', time: '07:00' }, since: { day: '2027-03-22', time: '07:00' }, running: false, pro: true,
  })
  const [[input]] = jest.mocked(rules.nextFor).mock.calls
  expect(input.tz_offset_minutes).toBe(utcOffsetMinutes(input.now))
})
