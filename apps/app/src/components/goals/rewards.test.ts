import type { GoalState } from '@lyftr/shared/src/pro/goals/next'
import type { Trained } from '@lyftr/shared/src/pro/types'
import { earned, halfwayStep } from './rewards'

const workout = (started_at: string) => ({ started_at, tz_offset_minutes: 0, exercises: [] }) as unknown as Trained
const state = (over: Partial<GoalState>): GoalState => ({ goal: 'pushups', began: '2026-03-01', start: 2, moves: [], sessions: [], ...over })
const AT = '2026-03-20T10:00:00.000Z'

describe('earned', () => {
  it('is nothing for a session whose workout is not there', () => {
    expect(earned([state({ sessions: [{ started_at: AT, step: 2 }] })], [], []).gear).toEqual([])
  })

  it('gives the headband once, however many copies of the workout there are', () => {
    const got = earned([state({ sessions: [{ started_at: AT, step: 2 }] })], [workout(AT), workout(AT)], [])
    expect(got.gear).toEqual(['headband'])
  })

  it('gives the patch for coming back after two weeks, not after thirteen days', () => {
    const states = [state({ sessions: [{ started_at: AT, step: 2 }] })]
    expect(earned(states, [workout('2026-03-06T10:00:00.000Z'), workout(AT)], []).gear).toContain('patch')
    expect(earned(states, [workout('2026-03-07T10:00:00.000Z'), workout(AT)], []).gear).not.toContain('patch')
  })

  it('gives the belt in the second half of the steps, and a plate only for a step gone past', () => {
    const step = halfwayStep('pushups')
    const sessions = [{ started_at: AT, step }]
    expect(earned([state({ start: step, sessions })], [workout(AT)], []).gear).toEqual(['headband', 'belt'])
    const moved = state({ start: step, sessions, moves: [{ at: '2026-03-21T10:00:00.000Z', day: '2026-03-21', to: step + 1 }] })
    expect(earned([moved], [workout(AT)], []).plates.map((p) => p.step)).toEqual(Array.from({ length: step }, (_, i) => i + 1))
  })

  it('gives the medal for a goal reached', () => {
    expect(earned([state({})], [], ['pushups']).gear).toEqual(['medal'])
  })
})

describe('the gym bag', () => {
  // Mondays: 2 March, 9 March, 16 March 2026.
  const on = (...days: string[]) => {
    const starts = days.map((d) => `${d}T10:00:00.000Z`)
    return { states: [state({ sessions: starts.map((started_at) => ({ started_at, step: 2 })) })], workouts: starts.map(workout) }
  }
  const got = (days: string[], planned: Record<string, 2 | 3>) => {
    const { states, workouts } = on(...days)
    return earned(states, workouts, [], planned).gear.includes('bag')
  }
  const two = { '2026-03-02': 2, '2026-03-09': 2, '2026-03-16': 2 } as const
  const six = ['2026-03-02', '2026-03-05', '2026-03-09', '2026-03-12', '2026-03-16', '2026-03-20']

  it('comes after three weeks running with what was planned', () => {
    expect(got(six, two)).toBe(true)
    expect(got(six.slice(0, 5), two)).toBe(false)
  })

  it('starts weeks on Monday, by the workout\'s own day', () => {
    // Sunday the 22nd belongs to the week of the 16th; Monday the 23rd does not.
    expect(got([...six.slice(0, 5), '2026-03-22'], two)).toBe(true)
    expect(got([...six.slice(0, 5), '2026-03-23'], two)).toBe(false)
  })

  it('counts a week planned lower as it was planned then', () => {
    expect(got(six, { ...two, '2026-03-09': 3 })).toBe(false)
    const three = [...six, '2026-03-07', '2026-03-18']
    expect(got(three, { '2026-03-02': 3, '2026-03-09': 2, '2026-03-16': 3 })).toBe(true)
  })

  it('does not count practice', () => {
    const { states, workouts } = on(...six)
    states[0].sessions![5].practice = true
    expect(earned(states, workouts, [], two).gear).not.toContain('bag')
  })
})

it('gives the plates below the start, jumped over and passed, and keeps them after a step back', () => {
  const steps = (s: Parameters<typeof state>[0], reached = false) => earned([state(s)], [], reached ? ['pushups'] : []).plates.map((p) => p.step)
  const to = (step: number, hour: number) => ({ at: `2026-03-2${hour}T10:00:00.000Z`, day: '2026-03-20', to: step })
  expect(steps({ start: 1 })).toEqual([])
  expect(steps({ start: 3 })).toEqual([1, 2])
  expect(steps({ start: 1, moves: [to(4, 0)] })).toEqual([1, 2, 3])
  expect(steps({ start: 1, moves: [to(4, 0), to(2, 1)] })).toEqual([1, 2, 3])
  expect(steps({ start: 6 }, true)).toEqual([1, 2, 3, 4, 5, 6, 7])
})
