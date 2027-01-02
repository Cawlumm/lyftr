import { MAP_SPANS } from '../types'
import { access, free, goesOn, mayMakeRoutine, type ProRecord } from './access'

const yearly: ProRecord = { status: 'on', plan: 'yearly', until: '2027-03-04' }
const once: ProRecord = { status: 'on', plan: 'once', until: null }
const ended: ProRecord = { status: 'ended', until: '2026-03-04' }
const none: ProRecord = { status: 'none' }

describe('access', () => {
  it.each<[string, Parameters<typeof access>[0], ReturnType<typeof access>]>([
    ['a server of one\'s own: all of it is there, and nothing is sold', { sold: false, own: true, kept: null }, { shop: false, pro: true, record: null }],
    ['there whatever a store would sell, said or was kept, or the shop is closed', { sold: true, own: true, closed: true, kept: ended, answer: none }, { shop: false, pro: true, record: null }],
    ['no store here: nothing offered', { sold: false, kept: null }, { shop: false, pro: false, record: null }],
    ['no store here, whatever was kept or answered', { sold: false, kept: yearly, answer: once }, { shop: false, pro: false, record: null }],
    ['the test build\'s switch: open with nothing to buy', { sold: false, unlocked: true, kept: null }, { shop: false, pro: true, record: null }],
    ['the switch changes nothing where there is a store', { sold: true, unlocked: true, kept: ended }, { shop: true, pro: false, record: ended }],
    ['bought: on', { sold: true, kept: null, answer: yearly }, { shop: true, pro: true, record: yearly }],
    ['bought on another phone: on at the next answer', { sold: true, kept: none, answer: once }, { shop: true, pro: true, record: once }],
    ['offline: the kept answer holds', { sold: true, kept: yearly }, { shop: true, pro: true, record: yearly }],
    ['no answer: the kept answer holds', { sold: true, kept: yearly, answer: null }, { shop: true, pro: true, record: yearly }],
    ['offline past the day it runs to: still the kept answer', { sold: true, kept: { ...yearly, until: '2020-01-01' } }, { shop: true, pro: true, record: { ...yearly, until: '2020-01-01' } }],
    ['expired or refunded: off at the next answer', { sold: true, kept: yearly, answer: ended }, { shop: true, pro: false, record: ended }],
    ['never bought', { sold: true, kept: null, answer: none }, { shop: true, pro: false, record: none }],
    ['never answered: not a no', { sold: true, kept: null }, { shop: true, pro: null, record: null }],
    ['closed, bought before: as ever', { sold: true, closed: true, kept: yearly }, { shop: true, pro: true, record: yearly, closed: true }],
    ['closed, never bought: nothing to buy, and not a no that locks', { sold: true, closed: true, kept: none }, { shop: false, pro: null, record: none, closed: true }],
    ['closed, run out: the same', { sold: true, closed: true, kept: ended }, { shop: false, pro: null, record: ended, closed: true }],
    ['closed, where nothing was sold anyway', { sold: false, closed: true, kept: null }, { shop: false, pro: false, record: null }],
  ])('%s', (_name, input, expected) => {
    expect(access(input)).toEqual(expected)
  })
})

describe('mayMakeRoutine', () => {
  const own = (n: number) => Array.from({ length: n }, () => ({}))
  const starter = { starter: true }

  it.each<[string, Parameters<typeof mayMakeRoutine>[0], boolean]>([
    ['under the limit', { access: { pro: false }, limit: 3, routines: own(2) }, true],
    ['at the limit', { access: { pro: false }, limit: 3, routines: own(3) }, false],
    ['over it (two offline phones ended with five)', { access: { pro: false }, limit: 3, routines: own(5) }, false],
    ['the starter plan does not count', { access: { pro: false }, limit: 3, routines: [starter, ...own(2)] }, true],
    ['three of their own besides the starter', { access: { pro: false }, limit: 3, routines: [starter, ...own(3)] }, false],
    ['only one starter plan is free of the count', { access: { pro: false }, limit: 3, routines: [starter, starter, ...own(2)] }, false],
    ['two starter plans and one of their own', { access: { pro: false }, limit: 3, routines: [starter, starter, ...own(1)] }, true],
    ['a generated plan when there is none is the free one', { access: { pro: false }, limit: 3, routines: own(3), starter: true }, true],
    ['also again, after the free one was deleted', { access: { pro: false }, limit: 3, routines: own(5), starter: true }, true],
    ['a further generated plan is one of their own', { access: { pro: false }, limit: 3, routines: [starter, ...own(3)], starter: true }, false],
    ['a further generated plan under the limit', { access: { pro: false }, limit: 3, routines: [starter, ...own(2)], starter: true }, true],
    ['Pro', { access: { pro: true }, limit: 3, routines: own(30) }, true],
    ['never answered', { access: { pro: null }, limit: 3, routines: own(30) }, true],
    ['no limit sent', { access: { pro: false }, routines: own(30) }, true],
    ['limit null', { access: { pro: false }, limit: null, routines: own(30) }, true],
    ['routines could not be read', { access: { pro: false }, limit: 3, routines: null }, true],
  ])('%s', (_name, input, expected) => {
    expect(mayMakeRoutine(input)).toBe(expected)
  })
})

it('a closed shop ends nothing that was begun, and begins nothing', () => {
  const closed = access({ sold: true, closed: true, kept: none })
  expect([goesOn(closed, true), goesOn(closed, false)]).toEqual([true, false])
  expect(goesOn(access({ sold: true, closed: true, kept: yearly }), false)).toBe(true)
  // Where Pro is not sold at all, having begun opens nothing.
  expect(goesOn(access({ sold: false, kept: null }), true)).toBe(false)
  expect(goesOn(access({ sold: true, kept: none }), false)).toBe(true)
  expect(goesOn(access({ sold: false, own: true, kept: null }), false)).toBe(true)
})

describe('the free limits', () => {
  const sent = { programs: 4, exercises: 8, scans_a_day: 5, chart_months: 6, suggestions: 2, changed_weeks: 1, muscle_map: 'month' } as const
  const locked = access({ sold: true, kept: none })
  const open: [string, ReturnType<typeof access>][] = [
    ['Pro', access({ sold: true, kept: yearly })],
    ['a server of one\'s own', access({ sold: false, own: true, kept: null })],
    ['no shop here', access({ sold: false, kept: null })],
    ['the store has not answered', access({ sold: true, kept: null })],
    ['a closed shop', access({ sold: true, closed: true, kept: none })],
    ['the test build\'s switch', access({ sold: false, unlocked: true, kept: null })],
  ]
  const nothingHolds = (f: ReturnType<typeof free>) => {
    expect((['programs', 'exercises', 'scans_a_day', 'suggestions', 'changed_weeks'] as const).map((what) => f.left(what, 99))).toEqual([null, null, null, null, null])
    expect([1, 12, null].map(f.reaches)).toEqual([true, true, true])
    expect(MAP_SPANS.map(f.maps)).toEqual([true, true, true, true])
  }

  it.each(open)('none hold: %s', (_name, a) => nothingHolds(free(a, sent)))
  it.each([['an older service', undefined], ['never an answer', null], ['none named', {}]])('none hold: %s', (_name, said) => nothingHolds(free(locked, said)))

  it.each([['never bought', none], ['run out', ended]])('are the numbers that were sent: %s', (_name, kept) => {
    const f = free(access({ sold: true, kept }), sent)
    expect([0, 3, 4, 20].map((used) => f.left('programs', used))).toEqual([4, 1, 0, 0])
    expect(f.left('scans_a_day', 3)).toBe(2)
    expect([1, 6, 7, 12, null].map(f.reaches)).toEqual([true, true, false, false, false])
    expect(MAP_SPANS.map(f.maps)).toEqual([true, true, false, false])
  })

  it('stop nothing where what was used could not be read', () => expect(free(locked, sent).left('exercises', null)).toBeNull())
})
