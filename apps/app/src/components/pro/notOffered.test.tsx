// Where Pro is not offered, none of it is on a screen or rung by the phone, and what was kept stays.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, render, renderHook, screen } from '@testing-library/react-native'
import { todayStr, type Access, type Program } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() }, usePathname: () => '/', useFocusEffect: () => {} }))
jest.mock('../../lib/notifications', () => ({
  phoneNotifications: { supported: () => true, permission: jest.fn(async () => 'granted'), ask: jest.fn(async () => true), schedule: jest.fn(async () => {}), cancel: jest.fn(async () => {}), onTapped: () => () => {} },
}))
jest.mock('../../lib/notificationPermission', () => ({ useNotificationPermission: () => ({ permission: 'granted', refresh: () => {} }) }))
let mockAccess: Access = { shop: false, pro: false, record: null }
jest.mock('../../shop', () => ({
  shopOwner: () => '7@http://own.test',
  useAccess: () => mockAccess,
  useSentLimits: () => ({ changed_weeks: 2 }),
  shopAccount: () => 'ONE',
  useProShown: () => mockAccess.shop || mockAccess.pro === true,
}))
jest.mock('../fit/data', () => ({ ...jest.requireActual('../fit/data'), useRoundsOf: jest.fn(() => ({})) }))

import { useAuthStore, useServerStore } from '../../lib/lyftr'
import { phoneNotifications } from '../../lib/notifications'
import { ReminderRow, TrainCard, useHomeGear, useReminders } from '../goals'
import { useHomeGoal } from '../goals/cards'
import { useGoalStore } from '../goals/store'
import { useRoundsOf } from '../fit/data'
import { useProgramWeek, useWeekPrograms } from '../fit'
import { useFitStore } from '../fit/store'

const phone = phoneNotifications as jest.Mocked<typeof phoneNotifications>
const rounds = useRoundsOf as jest.Mock
const OWNER = '7@http://own.test'
const HIDDEN: Access = { shop: false, pro: false, record: null }
const SOLD: Access = { shop: true, pro: false, record: { status: 'none' } }
const CLOSED: Access = { shop: false, pro: null, record: { status: 'none' }, closed: true }
// A server of one's own, and the test build's switch.
const OPEN: Access = { shop: false, pro: true, record: null }

const goals = {
  current: 'pushups' as const, remind: true, remindAt: '23:59', remindSince: { day: todayStr(), time: '00:00' }, worn: ['headband' as const],
  states: { pushups: { goal: 'pushups' as const, began: todayStr(), start: 1, moves: [], sessions: [] } },
}
const fitted = { started: {}, left: {}, programs: { 5: [{ uid: 'w1', from: '2026-01-05', to: '2026-01-11', kind: [], days: [], counted: '2026-01-05' }] }, weeks: ['2026-01-05'] }
const program = { id: 5, name: 'Mine', days: [{ id: 1, order_index: 0, is_rest_day: false, name: '', exercises: [{ id: 1, exercise_id: 1, order_index: 0, notes: '', sets: [{ set_number: 1, target_reps: 5, target_weight: 0 }] }] }], done_day_ids: [], current_day_index: 0 } as unknown as Program

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const kept = async () => [await AsyncStorage.getItem(`lyftr_goals:${OWNER}`), await AsyncStorage.getItem(`lyftr_fit:${OWNER}`)]

beforeEach(async () => {
  jest.clearAllMocks()
  await AsyncStorage.clear()
  await AsyncStorage.setItem(`lyftr_goals:${OWNER}`, JSON.stringify(goals))
  await AsyncStorage.setItem(`lyftr_fit:${OWNER}`, JSON.stringify(fitted))
  useAuthStore.setState({ user: { id: 7 } as never, isAuthenticated: true })
  useServerStore.setState({ serverUrl: 'http://own.test' })
  useGoalStore.setState({ owner: null, ready: false })
  useFitStore.setState({ owner: null, programs: {}, weeks: [], started: {}, left: {} })
  mockAccess = HIDDEN
})

function Ways() {
  const home = useHomeGoal({ dayOff: false, busy: false })
  return <><TrainCard />{home.strip}<ReminderRow /></>
}

it.each([['sold here', SOLD, true], ['open with nothing to buy', OPEN, true], ['not offered', HIDDEN, false]])('goal cards and the reminder row, %s', async (_, access, shown) => {
  mockAccess = access
  await render(<Ways />)
  await settle()
  expect(screen.queryByTestId('goal-train-card') !== null).toBe(shown)
  expect(screen.queryByTestId('goal-home') !== null).toBe(shown)
  expect(screen.toJSON() !== null).toBe(shown)
})

it.each([[SOLD, true], [HIDDEN, false]])('the mascot wears what was earned only where Pro is offered (%#)', async (access, shown) => {
  mockAccess = access
  const { result } = await renderHook(() => useHomeGear())
  await settle()
  expect(result.current.length > 0).toBe(shown)
})

it.each([[SOLD, true], [HIDDEN, false]])('the goal reminder is set only where Pro is offered (%#)', async (access, shown) => {
  mockAccess = access
  await renderHook(() => useReminders(true, true))
  await settle()
  // Taken off either way: one set while it was offered does not ring on.
  expect(phone.cancel).toHaveBeenCalled()
  expect(phone.schedule.mock.calls.length > 0).toBe(shown)
})

it.each([[SOLD, true], [OPEN, true], [HIDDEN, false]])('a program offers no change to its week where Pro is not offered (%#)', async (access, shown) => {
  mockAccess = access
  const { result } = await renderHook(() => useProgramWeek(program))
  await settle()
  expect(result.current.card !== null).toBe(shown)
})

it('a program without exercises has no week to change', async () => {
  mockAccess = SOLD
  const { result } = await renderHook(() => useProgramWeek({ ...program, days: program.days.map((d) => ({ ...d, exercises: [] })) }))
  await settle()
  expect(result.current.card).toBeNull()
})

it.each([[SOLD, [5]], [OPEN, [5]], [HIDDEN, []]])('a kept change is read into the programs only where Pro is offered (%#)', async (access, asked) => {
  mockAccess = access
  await renderHook(() => useWeekPrograms([program]))
  await settle()
  expect(rounds.mock.calls.at(-1)![0]).toEqual(asked)
})

it('keeps goals and changed weeks as they were while nothing of them is shown', async () => {
  const before = await kept()
  await render(<Ways />)
  await renderHook(() => useReminders(true, true))
  await renderHook(() => useProgramWeek(program))
  await renderHook(() => useWeekPrograms([program]))
  await settle()
  expect(useGoalStore.getState().states.pushups).toMatchObject({ goal: 'pushups', start: 1 })
  expect(await kept()).toEqual(before)
  // Offered again, it is all back.
  mockAccess = SOLD
  await render(<Ways />)
  await settle()
  expect(screen.getByTestId('goal-train-card')).toBeTruthy()
})

describe('the shop closed by the service', () => {
  beforeEach(() => { mockAccess = CLOSED })

  it('lets a goal and a changed week that were begun go on', async () => {
    await render(<Ways />)
    await settle()
    expect(screen.getByTestId('goal-train-card')).toBeTruthy()
    expect(screen.getByTestId('goal-home')).toBeTruthy()
    await renderHook(() => useReminders(true, true))
    await settle()
    expect(phone.schedule).toHaveBeenCalled()
    await renderHook(() => useWeekPrograms([program]))
    await settle()
    expect(rounds.mock.calls.at(-1)![0]).toEqual([5])
  })

  it('invites nobody else', async () => {
    await AsyncStorage.clear()
    useFitStore.setState({ weeks: [], programs: {}, started: {}, left: {} })
    await render(<Ways />)
    await settle()
    expect(screen.toJSON()).toBeNull()
    const { result } = await renderHook(() => useProgramWeek(program))
    await settle()
    expect(result.current.card).toBeNull()
  })
})
