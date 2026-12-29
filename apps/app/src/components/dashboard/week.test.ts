import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { addDays, type Program, type Workout } from '@lyftr/shared'
import { homeDay, rackWeek, workingSets } from './week'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const MONDAY = '2026-12-14'
const WEDNESDAY = '2026-12-16'
const sets = (n: number) => Array.from({ length: n }, (_, i) => ({ set_number: i + 1 }))
const day = (id: number, counts: number[]) => ({ id, order_index: id, is_rest_day: false, name: `Day ${id}`, exercises: counts.map((n) => ({ sets: sets(n) })) })
const plan = { id: 1, days: [day(1, [4, 3]), day(2, [3, 3, 3])], current_day_index: 0 } as unknown as Program
const workout = (id: number, on: string, counts: number[], warmups = 0) => ({
  id, started_at: `${on}T12:00:00Z`, tz_offset_minutes: 0,
  exercises: counts.map((n) => ({ sets: [...sets(n), ...sets(warmups).map((s) => ({ ...s, is_warmup: true }))] })),
}) as unknown as Workout

describe('rackWeek', () => {
  const week = (over: Partial<Parameters<typeof rackWeek>[0]> = {}) =>
    rackWeek({ today: WEDNESDAY, listed: [], queued: [], plan: { program: plan, day: plan.days[0] }, daysPerWeek: 3, ...over })

  it('is Monday to Sunday, a plate for each working set and none for a warm-up', () => {
    const days = week({ listed: [workout(7, MONDAY, [4, 2], 2)] })
    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(MONDAY, i)))
    expect(days[0]).toMatchObject({ how: 'done', groups: [4, 2], workoutId: 7 })
    expect(workingSets(workout(1, MONDAY, [2], 3).exercises)).toEqual([2])
  })

  it('gives today and the days still to come their turn of the program', () => {
    const days = week({ listed: [workout(7, MONDAY, [4])] })
    expect(days[2]).toMatchObject({ how: 'plan', groups: [4, 3] })
    expect(days.filter((d) => d.how === 'later').map((d) => d.groups)).toEqual([[3, 3, 3]])
  })

  it('without days a week, plans today alone', () => {
    expect(week({ daysPerWeek: 0, listed: [workout(6, addDays(MONDAY, -14), [4])] }).filter((d) => d.how !== 'none').map((d) => d.day)).toEqual([WEDNESDAY])
    expect(week({ daysPerWeek: 0, listed: [workout(7, WEDNESDAY, [4])] }).filter((d) => d.how !== 'none')).toHaveLength(1)
  })

  it('without a plan, shows only what was done', () => {
    expect(week({ plan: null }).every((d) => d.how === 'none')).toBe(true)
  })

  it('marks a workout that still waits to upload, with nothing to open', () => {
    const days = week({ queued: [workout(0, MONDAY, [5])] })
    expect(days[0]).toMatchObject({ how: 'done', queued: true, groups: [5] })
    expect(days[0].workoutId).toBeUndefined()
  })

  it('the first workout is on no day until one is chosen, then on that one and its week', () => {
    const at = (picked?: string) => week({ picked }).map((d) => d.how)
    expect(at()).toEqual(Array(7).fill('none'))
    expect(at(addDays(WEDNESDAY, 1))).toEqual(['none', 'none', 'none', 'later', 'none', 'later', 'none'])
  })

  it('draws the running workout on today, with its ticked sets', () => {
    expect(week({ live: { groups: [4, 3], filled: [2, 0] } })[2]).toMatchObject({ how: 'plan', groups: [4, 3], filled: [2, 0] })
  })
})

describe('the colour of a day', () => {
  const named = (id: number, on: string, name: string) => ({ ...workout(id, on, [3]), name }) as Workout
  const three = { id: 1, days: ['Push', 'Pull', 'Legs'].map((name, i) => ({ ...day(i + 1, [3]), name })), current_day_index: 0 } as unknown as Program
  const colours = (listed: Workout[]) => rackWeek({ today: WEDNESDAY, listed, queued: [], plan: { program: three, day: three.days![1] }, daysPerWeek: 3 }).map((d) => d.colour)

  it('is its kind of workout, as in the month, and what a planned day will be', () => {
    const got = colours([named(1, MONDAY, 'Push')])
    expect(got[0]).toBe(0)
    expect(got[2]).toBe(1)
    expect(got.filter((c) => c !== undefined)).toHaveLength(3)
  })

  it('stays when the plan is another one', () => {
    const odd = (names: string[]) => rackWeek({ today: WEDNESDAY, listed: [named(2, '2026-12-15', names[1]), named(1, MONDAY, names[0])], queued: [], plan: null }).slice(0, 2).map((d) => d.colour)
    expect(odd(['Upper', 'Lower'])).toEqual([0, 1])
  })
})

describe('homeDay', () => {
  const at = (trained: string[], daysPerWeek?: number) => homeDay({ trained, daysPerWeek, today: WEDNESDAY })

  it('the first workout, then the one due', () => {
    expect(at([])).toEqual({ mode: 'first' })
    expect(at([addDays(WEDNESDAY, -20)], 3)).toEqual({ mode: 'ready' })
    expect(at([addDays(WEDNESDAY, -20)])).toEqual({ mode: 'ready' })
  })

  it('a chosen day goes before the suggested one, until it is there', () => {
    const friday = addDays(WEDNESDAY, 2)
    const with_ = (picked: string) => homeDay({ trained: [addDays(WEDNESDAY, -1)], daysPerWeek: 3, today: WEDNESDAY, picked })
    expect(with_(friday)).toEqual({ mode: 'dayOff', on: friday })
    expect(with_(WEDNESDAY)).toEqual({ mode: 'ready' })
  })

  it('a day off says when the next one is', () => {
    expect(at([addDays(WEDNESDAY, -1)], 3)).toMatchObject({ mode: 'dayOff', on: addDays(WEDNESDAY, 1) })
  })

  it('trained today', () => {
    expect(at([WEDNESDAY], 3)).toMatchObject({ mode: 'doneToday' })
    expect(at([WEDNESDAY])).toEqual({ mode: 'doneToday', on: '' })
  })

  it('the week\'s number met', () => {
    expect(at([MONDAY, addDays(MONDAY, 1), WEDNESDAY], 3)).toMatchObject({ mode: 'weekDone', count: 3, on: addDays(MONDAY, 7) })
    // The week under it shows a plate a day, so two on one day are one here too.
    expect(at([MONDAY, MONDAY, addDays(MONDAY, 1), WEDNESDAY], 3)).toMatchObject({ mode: 'weekDone', count: 3 })
    expect(at([MONDAY, WEDNESDAY, WEDNESDAY], 3)).toMatchObject({ mode: 'doneToday' })
  })
})

it('keeps the sets already done today under a second workout that is running', () => {
  const days = rackWeek({ today: WEDNESDAY, listed: [workout(7, WEDNESDAY, [4, 2])], queued: [], plan: null, live: { groups: [3], filled: [1] } })
  expect(days[2]).toMatchObject({ how: 'plan', groups: [4, 2, 3], filled: [4, 2, 1] })
})
