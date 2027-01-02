import { addDays } from '@lyftr/shared'
import type { GoalState } from '@lyftr/shared/src/pro/goals/next'
import type { Trained } from '@lyftr/shared/src/pro/types'
import { planReminders, type ReminderInput } from './reminder'

// 2027-03-22 is a Monday; Europe's clocks go forward on Sunday the 28th, America's on the 14th.
const MON = '2027-03-22'
const day = (n: number) => addDays(MON, n)
const at = (d: string) => `${d}T12:00:00.000Z`
const trained = (d: string) => ({ started_at: at(d), tz_offset_minutes: 0, exercises: [] }) as unknown as Trained
const stateWith = (...days: string[]): GoalState => ({ goal: 'pushups', began: days[0] ?? MON, start: 1, moves: [], sessions: days.map((d) => ({ started_at: at(d) })) as GoalState['sessions'] })

function plan(days: string[], over: Partial<ReminderInput> = {}) {
  return planReminders({
    state: stateWith(...days), workouts: days.map(trained), moveOf: () => undefined, others: [], on: true, time: '08:00',
    now: { day: MON, time: '07:00' }, since: { day: MON, time: '07:00' }, running: false, pro: true, ...over,
  })
}
const days = (p: ReturnType<typeof plan>) => p.map((one) => `${one.kind} ${one.day} ${one.time}`)

it('plans the day a session is due and once more a week later', () => {
  const planned = plan([])
  expect(days(planned)).toEqual([`due ${MON} 08:00`, `again ${day(7)} 08:00`])
  expect(planned[0].minutes).toBeGreaterThan(0)
})

it('plans nothing for a day whose session is done, and the next due day instead', () => {
  const planned = plan([MON], { now: { day: MON, time: '07:00' } })
  expect(planned[0].day > MON).toBe(true)
  expect(planned.map((one) => one.kind)).toEqual(['due', 'again'])
})

it('waits for the next week once two sessions are in this one', () => {
  const planned = plan([MON, day(2)], { now: { day: day(2), time: '20:00' } })
  expect(planned[0].day).toBe(day(7))
})

it('asks once more after a missed day, then is silent', () => {
  const first = plan([MON], { now: { day: MON, time: '20:00' } })[0].day
  const missed = plan([MON], { now: { day: addDays(first, 1), time: '09:00' } })
  expect(days(missed)).toEqual([`again ${addDays(first, 7)} 08:00`])
  expect(plan([MON], { now: { day: addDays(first, 7), time: '08:00' } })).toEqual([])
  expect(plan([MON], { now: { day: addDays(first, 40), time: '07:00' } })).toEqual([])
})

it('forgets a deleted session: its day is due again', () => {
  const planned = plan([MON], { workouts: [], now: { day: MON, time: '07:00' } })
  expect(planned[0].day).toBe(MON)
})

it('starts tomorrow when the time of day it was switched on has passed', () => {
  const late = { day: MON, time: '20:00' }
  expect(plan([], { now: late, since: late })[0]).toMatchObject({ kind: 'due', day: day(1) })
})

it('leaves out a session under way', () => {
  expect(plan([], { running: true })[0].day).toBe(day(1))
})

it('says the wall clock across a clock change, whatever the zone', () => {
  const planned = plan([], { time: '02:30', now: { day: '2027-03-27', time: '09:00' }, since: { day: '2027-03-28', time: '00:00' } })
  expect(days(planned)).toEqual(['due 2027-03-28 02:30', 'again 2027-04-04 02:30'])
})

it.each<[string, Partial<ReminderInput>]>([
  ['switched off', { on: false }],
  ['no goal, or the goal ended', { state: undefined }],
  ['the free week over without Pro', { pro: false, now: { day: day(9), time: '07:00' }, since: { day: day(9), time: '07:00' } }],
])('plans none when %s', (_, over) => {
  const done = [0, 2, 7].map(day)
  expect(plan(done, over)).toEqual([])
})

it('goes on after the free week with Pro, or while the store has not said', () => {
  const done = [0, 2, 7].map(day)
  for (const pro of [true, null]) expect(plan(done, { pro, now: { day: day(9), time: '07:00' }, since: { day: day(9), time: '07:00' } }).length).toBeGreaterThan(0)
})
