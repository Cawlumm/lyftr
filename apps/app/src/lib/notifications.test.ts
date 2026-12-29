import * as library from 'expo-notifications'
import appJson from '../../app.json'
import { phoneNotifications } from './notifications'

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  SchedulableTriggerInputTypes: { DATE: 'date' },
  AndroidImportance: { LOW: 2, DEFAULT: 3 },
}))

const lib = jest.mocked(library)
const channel = { id: 'c', name: 'C' }
const answer = (granted: boolean, status: string) => ({ granted, status }) as Awaited<ReturnType<typeof library.getPermissionsAsync>>

// First: the library is loaded once.
it('takes off the handler the library installs when it is loaded', async () => {
  await phoneNotifications.schedule({ id: 'a', title: 'T', at: 1000, channel })
  expect(lib.setNotificationHandler.mock.calls).toEqual([[null]])
})

it('sets a vibrating one for the instant, on a channel with no sound', async () => {
  const vibrate = [0, 400]
  await phoneNotifications.schedule({ id: 'a', title: 'T', at: 1000, channel: { ...channel, vibrate } })
  expect(lib.setNotificationChannelAsync).toHaveBeenLastCalledWith('c', { name: 'C', importance: 3, sound: null, enableVibrate: true, vibrationPattern: vibrate })
  expect(lib.scheduleNotificationAsync).toHaveBeenLastCalledWith({
    identifier: 'a', content: { title: 'T', sound: false, vibrate },
    trigger: { type: 'date', date: 1000, channelId: 'c' },
  })
})

it('asks the phone only while it has not been answered', async () => {
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(false, 'denied'))
  expect(await phoneNotifications.ask(channel)).toBe(false)
  expect(lib.requestPermissionsAsync).not.toHaveBeenCalled()
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(false, 'undetermined'))
  expect(await phoneNotifications.ask(channel)).toBe(true)
  expect(lib.requestPermissionsAsync).toHaveBeenCalled()
})

// Without the option prebuild writes aps-environment, the push entitlement, into the iPhone app.
it('keeps the push entitlement out of the iPhone build', () => {
  expect(appJson.expo.plugins).toContainEqual(['expo-notifications', { enableRemoteNotifications: false }])
})
