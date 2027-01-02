import AsyncStorage from '@react-native-async-storage/async-storage'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return {
    client: { keptAPI: { list: jest.fn(async () => { throw new Error('404') }), put: jest.fn() }, programAPI: { list: jest.fn(async () => []) } },
    phoneData: { weeks: { changes: jest.fn(), saveChanges: jest.fn() } },
    useAuthStore: create(() => ({ user: { id: 7 }, isAuthenticated: true })),
    useServerStore: create(() => ({ serverUrl: 'http://own.test' })),
  }
})

import { useAuthStore } from '../../lib/lyftr'
import { free, todayStr, weekStartOf } from '@lyftr/shared'
import type { Change, ChangedDay } from '@lyftr/shared/src/pro/types'
import { agreeWeek, leaveOffer, loadFit, noteStarted, pastFree, undoWeek, useFitStore } from './store'

const KEY = 'lyftr_fit:7@http://own.test'
const day = { id: 2, order_index: 1, is_rest_day: false, name: '', exercises: [], covers: ['1', '2'], why: [], met: true, startable: true } as ChangedDay
const monday = weekStartOf(todayStr())
const agree = (id: number) => agreeWeek(id, { changes: [{ from: todayStr(), to: '2999-01-01', kind: ['days'], days: [day], counted: monday } as Change] })
const live = (id: number) => useFitStore.getState().programs[id].filter((c) => !c.ended)

// Two changed weeks are free.
const two = free({ shop: true, pro: false }, { changed_weeks: 2 })

it('keeps a week on the phone, undoes it, and clears it on sign out', async () => {
  await agree(5)
  expect(live(5)[0].days).toHaveLength(1)
  expect(useFitStore.getState().weeks).toEqual([monday])
  expect(await AsyncStorage.getItem(KEY)).toContain('"covers":["1","2"]')

  await undoWeek(5)
  expect(live(5)).toEqual([])
  expect(useFitStore.getState().programs[5]).toHaveLength(1)

  useAuthStore.setState({ user: null, isAuthenticated: false })
  expect(useFitStore.getState().programs).toEqual({})
  expect(await AsyncStorage.getItem(KEY)).toBeNull()
  useAuthStore.setState({ user: { id: 8 } as never, isAuthenticated: true })
  await loadFit()
  expect(useFitStore.getState().programs).toEqual({})
})

it('asks for Pro at the third changed week, not for a week already changed', () => {
  expect(pastFree([], '2026-03-16', two)).toBe(false)
  expect(pastFree(['2026-03-02'], '2026-03-16', two)).toBe(false)
  expect(pastFree(['2026-03-02', '2026-03-09'], '2026-03-16', two)).toBe(true)
  expect(pastFree(['2026-03-02', '2026-03-16'], '2026-03-18', two)).toBe(false)
})

it('keeps what was started through undo and another change', async () => {
  await agree(6)
  noteStarted(6, { id: 2, day: '2026-03-16', covers: [1, 2] })
  await undoWeek(6)
  await agree(6)
  expect(useFitStore.getState().started[6]).toEqual([{ id: 2, day: '2026-03-16', covers: [1, 2] }])
})

it('counts a week changed on a Sunday as the one to come', () => {
  expect(pastFree(['2026-03-02', '2026-03-16'], '2026-03-15', two)).toBe(false)
  expect(pastFree(['2026-03-02', '2026-03-09'], '2026-03-15', two)).toBe(true)
})

it('remembers that an easier start was left, for that break only', () => {
  leaveOffer(6, '2026-02-01')
  expect(useFitStore.getState().left).toEqual({ 6: '2026-02-01' })
})

it('has the changes among the phone\'s own data where that is used, and keeps none of them beside it', async () => {
  const { phoneData } = jest.requireMock('../../lib/lyftr')
  useAuthStore.setState({ user: { id: 9 } as never, place: 'phone' } as never)
  phoneData.weeks.changes.mockResolvedValue({ programs: { 3: [{ from: monday, to: monday, kind: [], days: [] }] }, counted: [monday] })
  await loadFit()
  expect(useFitStore.getState()).toMatchObject({ programs: { 3: [{ from: monday }] }, weeks: [monday] })
  phoneData.weeks.saveChanges.mockResolvedValue({ programs: { 3: [] }, counted: ['2026-01-05', monday] })
  await agree(3)
  expect(phoneData.weeks.saveChanges).toHaveBeenCalledWith(3, expect.arrayContaining([expect.objectContaining({ to: '2999-01-01' })]))
  expect(useFitStore.getState()).toMatchObject({ programs: { 3: [] }, weeks: ['2026-01-05', monday] })
  leaveOffer(3, '2026-02-01')
  expect(await AsyncStorage.getItem('lyftr_fit:9@http://own.test')).toBe(JSON.stringify({ started: {}, left: { 3: '2026-02-01' } }))
  // What could not be written is said, not shown as done.
  phoneData.weeks.saveChanges.mockRejectedValue(new Error('full'))
  await expect(agree(3)).rejects.toThrow('full')
})
