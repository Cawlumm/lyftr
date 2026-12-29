import { i18n, type RackLift, type UserSettings } from '@lyftr/shared'
import { rackRows } from './rows'

const t = ((key: string, opts?: object) => i18n.t(key as never, opts as never)) as never
const lift = (now: number, then: number, over: Partial<RackLift> = {}): RackLift => ({
  exerciseId: 1, name: 'Pullups', picture: 'doll-pull-up', bodyweight: true, heaviest: 0, sets: 4,
  looks: { now: { weight: 0, reps: now }, t: { weight: 0, reps: then } }, ...over,
})
const row = (l: RackLift, look: 'now' | 't' | 'y' = 'now', range: 't' | 'y' = 't') =>
  rackRows([l], look, range, 'lbs', {} as UserSettings, t, '2027-02-22')[0]

beforeEach(async () => { await i18n.changeLanguage('en') })

it('says how many reps a body lift gained, on the row and aloud', () => {
  expect(row(lift(14, 12))).toMatchObject({ value: '14 reps', note: '2 more than in November', label: 'Pullups, 14 reps, 2 more than in November' })
})

it('says it in Spanish', async () => {
  await i18n.changeLanguage('es')
  expect(row(lift(14, 12)).note).toBe('2 más que en noviembre')
})

it('says a year ago by that, not by a month that is this one', () => {
  const year = lift(14, 9)
  year.looks.y = year.looks.t
  expect(row(year, 'now', 'y').note).toBe('5 more than a year ago')
})

it('keeps the line empty on a look back, so the rack holds still', () => {
  expect(row(lift(14, 12), 't')).toMatchObject({ value: '12 reps', note: ' ', label: 'Pullups, 12 reps' })
})

it.each([
  ['no more reps', lift(12, 12)],
  ['fewer', lift(10, 12)],
  ['nothing then', lift(10, 8, { looks: { now: { weight: 0, reps: 10 } } })],
  ['another added weight', lift(10, 8, { looks: { now: { weight: 25, reps: 10 }, t: { weight: 10, reps: 8 } } })],
  ['a lift done with a weight', lift(10, 8, { bodyweight: false, picture: 'press' })],
])('claims nothing with %s', (_, l) => {
  expect(row(l).note).toBeUndefined()
})

it('writes the unit beside a weight on the rack', () => {
  const bench = lift(8, 8, { bodyweight: false, picture: 'press', looks: { now: { weight: 250, reps: 5 } } })
  expect(row(bench).value).toBe('250 lb × 5')
})
