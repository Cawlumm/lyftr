import { todayStr, i18n } from '@lyftr/shared'
import { phoneNotifications } from '../../lib/notifications'
import { replan, useReminderPlan } from './reminders'
import { useGoalStore } from './store'
import * as store from './store'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('../../lib/notifications', () => ({ phoneNotifications: { supported: () => true, permission: jest.fn(async () => 'granted'), schedule: jest.fn(async () => {}), cancel: jest.fn(async () => {}) } }))
jest.mock('../../shop', () => ({ shopOwner: () => 'u@s', useAccess: () => ({ pro: true }) }))

const phone = phoneNotifications as jest.Mocked<typeof phoneNotifications>
const asked = { signedIn: true, pro: true, t: i18n.t.bind(i18n), pending: [] }

// A clock of its own: in the last minute of a real day the 23:59 reminder is rightly not set any more.
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2027, 0, 15, 12), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  jest.clearAllMocks()
  jest.spyOn(store, 'loadGoals').mockResolvedValue()
  useGoalStore.setState({ ready: true, owner: 'u@s', current: 'pushups', remind: true, remindAt: '23:59', remindSince: { day: todayStr(), time: '00:00' }, states: { pushups: { goal: 'pushups', began: todayStr(), start: 1, moves: [], sessions: [] } } })
})

afterEach(() => { jest.useRealTimers() })

it('takes both off before it sets the new ones, by its own two names only', async () => {
  await replan(asked)
  expect(phone.cancel.mock.calls.map(([id]) => id)).toEqual(['lyftr.goal-reminder', 'lyftr.goal-reminder-again'])
  expect(phone.schedule.mock.calls.map(([n]) => n.id)).toEqual(['lyftr.goal-reminder', 'lyftr.goal-reminder-again'])
  expect(phone.schedule.mock.calls[0][0].title).toMatch(/^Push-ups today, about \d+ minutes\.$/)
  expect(phone.schedule.mock.calls[1][0].title).toBe('Your plates are where you left them.')
  expect(useReminderPlan.getState().planned).toHaveLength(2)
})

it.each([
  ['signed out', { signedIn: false }, {}],
  ['no longer wanted', {}, { remind: false }],
  ['the goal ended', {}, { current: null }],
])('only takes them off when %s', async (_, over, kept) => {
  useGoalStore.setState(kept)
  await replan({ ...asked, ...over })
  expect(phone.cancel).toHaveBeenCalledTimes(2)
  expect(phone.schedule).not.toHaveBeenCalled()
})

it('sets nothing without the permission', async () => {
  phone.permission.mockResolvedValueOnce('denied')
  await replan(asked)
  expect(phone.schedule).not.toHaveBeenCalled()
})
