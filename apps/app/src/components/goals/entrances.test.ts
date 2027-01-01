import type { Exercise } from '@lyftr/shared'
import type { Next } from '@lyftr/shared/src/pro/goals/next'
import { startTest } from '@lyftr/shared/src/pro/goals/start'
import type { Trained } from '@lyftr/shared/src/pro/types'
import {
  drawn, exerciseEntrance, factsOf, FIRST_ANSWER, homeEntrance, NO_FACTS, offered, popupDue, POPUP_ANSWERS, priced,
  type HomeAsked, type PopupAsked,
} from './entrances'

const TODAY = '2026-03-20'
const facts = { ...NO_FACTS, finished: 3 }
const none = { current: null, states: {} }
const on = { current: 'pushups' as const, states: { pushups: { goal: 'pushups' as const, began: '2026-03-01', start: 3, moves: [] } } }
const hosted = { shop: true, pro: false }

const asked = (over: Partial<HomeAsked> = {}): HomeAsked => ({
  shown: true, today: TODAY, entry: {}, standing: none, facts, running: false, access: hosted,
  next: undefined, dayOff: false, busy: false, proToday: false, ...over,
})
const popup = (over: Partial<PopupAsked> = {}): PopupAsked => ({
  shown: true, today: TODAY, entry: {}, standing: none, facts, running: false, access: hosted,
  stopped: false, otherAsks: false, intro: false, ...over,
})
const session = (over: object = {}) => ({ kind: 'session', step: 3, due: 'due', free: { open: true, done: 0 }, ...over }) as unknown as Next
const goal = (next: Next, over: Partial<HomeAsked> = {}) => homeEntrance(asked({ standing: on, next, ...over }))

const days = (n: number) => Array.from({ length: n }, (_, i) => `2026-02-${String(i + 1).padStart(2, '0')}`)

describe('which goal is offered', () => {
  it('is push-ups by default, and while no bar is known', () => {
    expect(offered(NO_FACTS)).toBe('pushups')
    expect(offered({ ...NO_FACTS, tenPushups: true })).toBe('pushups')
    expect(offered(NO_FACTS, ['machine'])).toBe('pushups')
  })
  it('is the pull-up only with a bar and ten push-ups', () => {
    expect(offered({ ...NO_FACTS, tenPushups: true, bar: true })).toBe('pullup')
    expect(offered({ ...NO_FACTS, tenPushups: true }, ['cable'])).toBe('pullup')
  })
  it('is nothing for somebody with both', () => {
    expect(offered({ ...NO_FACTS, tenPushups: true, pullup: true })).toBeNull()
  })
  it('is read from the workouts, and what was once logged stays', () => {
    const workout = (name: string, reps: number, at: string) => ({ started_at: at, exercises: [{ exercise: { name, equipment: 'body-only' }, sets: [{ reps }] }] }) as unknown as Trained
    const read = factsOf([workout('Pushups', 10, '2026-03-01T10:00:00Z'), workout('Inverted Row', 5, '2026-03-02T10:00:00Z')], null)
    expect(read).toEqual({ finished: 2, tenPushups: true, pullup: false, bar: true })
    expect(factsOf([], read)).toEqual({ ...read, finished: 0 })
    expect(factsOf([workout('Pushups', 9, '2026-03-01T10:00:00Z')], null).tenPushups).toBe(false)
  })
})

describe('Home, no goal', () => {
  it('invites from the first finished workout, with price words only where something is sold', () => {
    expect(homeEntrance(asked({ facts: { ...facts, finished: 0 } }))).toBeNull()
    expect(homeEntrance(asked({ facts: null }))).toBeNull()
    expect(homeEntrance(asked())).toEqual({ kind: 'invite', goal: 'pushups', priced: true })
    expect(priced({ shop: false, pro: true })).toBe(false)
    expect(priced({ shop: true, pro: true })).toBe(false)
  })
  it('ends for good once put away, and after ten days seen without a tap', () => {
    expect(homeEntrance(asked({ entry: { away: true } }))).toBeNull()
    expect(homeEntrance(asked({ entry: { seen: days(10) } }))).toBeNull()
    // The tenth day is still a day it shows.
    expect(homeEntrance(asked({ entry: { seen: [...days(9), TODAY] } }))).not.toBeNull()
    expect(drawn({ seen: days(9) }, { kind: 'invite', goal: 'pushups', priced: true }, TODAY)).toEqual({ seen: [...days(9), TODAY] })
    expect(drawn({ seen: [TODAY] }, { kind: 'invite', goal: 'pushups', priced: true }, TODAY)).toBeNull()
  })
  it('waits for another day where Home already shows something extra, and during a workout', () => {
    expect(homeEntrance(asked({ busy: true }))).toBeNull()
    expect(homeEntrance(asked({ running: true }))).toBeNull()
    expect(homeEntrance(asked({ proToday: true }))).toBeNull()
  })
  it('is gone with the try page switch', () => {
    expect(homeEntrance(asked({ shown: false }))).toBeNull()
    expect(goal(session(), { shown: false })).toBeNull()
  })
})

describe('Home, with a goal', () => {
  it('says a due session whatever else Home shows, and takes the button on a day off', () => {
    expect(goal(session(), { busy: true })).toEqual({ kind: 'due', goal: 'pushups', step: 3, takeover: false })
    expect(goal(session(), { dayOff: true })).toMatchObject({ kind: 'due', takeover: true })
  })
  it('rests after "Rest today instead", or until the day it is due', () => {
    expect(goal(session(), { dayOff: true, entry: { rested: TODAY } })).toEqual({ kind: 'rest', goal: 'pushups', step: 3, from: '2026-03-21' })
    expect(goal(session({ due: 'wait', from: '2026-03-23' }))).toEqual({ kind: 'rest', goal: 'pushups', step: 3, from: '2026-03-23' })
  })
  it('says the free week is over for seven days, never to Pro or an own server', () => {
    const over = session({ free: { open: false, done: 3 } })
    expect(goal(over)).toMatchObject({ kind: 'over', step: 3 })
    // Not on the day the Pro page came by itself; a session that is due asks for nothing.
    expect(goal(over, { proToday: true })).toBeNull()
    expect(goal(session(), { proToday: true })).toMatchObject({ kind: 'due' })
    expect(goal(over, { entry: { over: '2026-03-14' } })).toMatchObject({ kind: 'over' })
    expect(goal(over, { entry: { over: '2026-03-13' } })).toBeNull()
    expect(goal(over, { entry: { overAway: true } })).toBeNull()
    expect(goal(over, { access: { shop: false, pro: true } })).toMatchObject({ kind: 'due' })
  })
  it('shows a reached goal for seven days', () => {
    const reached = { kind: 'reached', free: { open: true, done: 9 } } as unknown as Next
    expect(goal(reached)).toEqual({ kind: 'reached', goal: 'pushups' })
    expect(goal(reached, { entry: { reached: { goal: 'pushups', day: '2026-03-13' } } })).toBeNull()
  })
})

describe('the pop-up', () => {
  it('comes after the third finished workout or a later one', () => {
    expect(popupDue(popup({ facts: { ...facts, finished: 2 } }))).toBe(false)
    expect(popupDue(popup())).toBe(true)
    expect(popupDue(popup({ facts: { ...facts, finished: 9 } }))).toBe(true)
  })
  it.each<[string, Partial<PopupAsked>]>([
    ['shown before', { entry: { popup: '2026-01-01' } }],
    ['goals opened', { entry: { opened: true } }],
    ['the invitation put away', { entry: { away: true } }],
    ['a goal held', { standing: on }],
    ['the questions begun', { intro: true }],
    ['a workout stopped early', { stopped: true }],
    ['a workout running', { running: true }],
    ['something else asking', { otherAsks: true }],
    ['the try page switch off', { shown: false }],
    ['the pull-up offered instead', { facts: { ...facts, tenPushups: true, bar: true } }],
  ])('never comes with %s', (_, over) => {
    expect(popupDue(popup(over))).toBe(false)
  })
  it('hands the start test one of its own floor answers, which only picks where the tries begin', () => {
    for (const value of POPUP_ANSWERS) {
      const found = startTest('pushups', [FIRST_ANSWER[value]])
      expect(found).toMatchObject({ done: false, question: { ask: 'five' } })
    }
    expect(startTest('pushups', [FIRST_ANSWER.ten])).toEqual(startTest('pushups', [FIRST_ANSWER.five]))
  })
})

describe('an exercise page', () => {
  const move = (name: string, over: object = {}) => ({ name, ...over }) as unknown as Exercise
  const at = (name: string, over: Partial<Parameters<typeof exerciseEntrance>[0]> = {}) =>
    exerciseEntrance({ shown: true, standing: none, facts, ...over }, move(name))

  it('leads in from a move on the climb that is still needed', () => {
    expect(at('Incline Push-Up')).toBe('pushups')
    expect(at('Pushups')).toBe('pushups')
    expect(at('Bench Press')).toBeNull()
    // No bar known: the pull-up is not offered.
    expect(at('Inverted Row')).toBeNull()
    expect(at('Inverted Row', { facts: { ...facts, tenPushups: true, bar: true } })).toBe('pullup')
  })
  it('stops with a goal, with ten push-ups, and with the switch', () => {
    expect(at('Incline Push-Up', { standing: on })).toBeNull()
    expect(at('Incline Push-Up', { facts: { ...facts, tenPushups: true } })).toBeNull()
    expect(at('Incline Push-Up', { shown: false })).toBeNull()
  })
})

it('somebody who presses well is not offered push-ups on a counter', () => {
  const lifted = (name: string, weight: number, reps: number) => factsOf([{ started_at: '2026-03-01T10:00:00Z', tz_offset_minutes: 0, exercises: [{ exercise: { name }, sets: [{ weight, reps }] }] } as never], null)
  expect(offered(lifted('Barbell Bench Press', 135, 5))).toBeNull()
  expect(offered(lifted('Dips - Triceps Version', 0, 8))).toBeNull()
  expect(offered(lifted('Barbell Bench Press', 135, 5), ['machine'])).toBe('pullup')
  expect(offered(lifted('Barbell Bench Press', 45, 10))).toBe('pushups')
})
