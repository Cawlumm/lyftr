import * as library from 'expo-notifications'
import { Platform } from 'react-native'
import { phoneNotifications } from './notifications'

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getExactAlarmPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  SchedulableTriggerInputTypes: { CALENDAR: 'calendar', DATE: 'date' },
  AndroidImportance: { LOW: 2 },
}))

const lib = jest.mocked(library)
const channel = { id: 'c', name: 'C' }
const answer = (granted: boolean, status: string) => ({ granted, status }) as Awaited<ReturnType<typeof library.getPermissionsAsync>>

// First: the library is loaded once.
it('takes off the handler the library installs when it is loaded', async () => {
  await phoneNotifications.schedule({ id: 'a', title: 'T', day: '2027-03-28', time: '08:00', channel })
  expect(lib.setNotificationHandler.mock.calls).toEqual([[null]])
})

it('asks the iPhone for a calendar time, months from one, with no sound', async () => {
  await phoneNotifications.schedule({ id: 'a', title: 'T', day: '2027-03-28', time: '08:05', channel })
  expect(lib.scheduleNotificationAsync).toHaveBeenLastCalledWith({
    identifier: 'a', content: { title: 'T', sound: false },
    trigger: { type: 'calendar', year: 2027, month: 3, day: 28, hour: 8, minute: 5, second: 0 },
  })
})

it('asks the phone only while it has not been answered, for the sound too', async () => {
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(false, 'denied'))
  expect(await phoneNotifications.ask(channel)).toBe(false)
  expect(lib.requestPermissionsAsync).not.toHaveBeenCalled()
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(false, 'undetermined'))
  expect(await phoneNotifications.ask(channel)).toBe(true)
  expect(lib.requestPermissionsAsync).toHaveBeenCalledWith({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })
})

it.each([
  ['it is granted', true, true, true],
  ['it can be asked for', false, true, false],
  ['the build does not declare it', false, false, null],
])('knows of the exact moment on Android: %s', async (_, granted, canAskAgain, said) => {
  const os = Platform.OS
  expect(await phoneNotifications.exact()).toBeNull()
  Platform.OS = 'android'
  lib.getExactAlarmPermissionsAsync.mockResolvedValueOnce({ granted, canAskAgain } as never)
  expect(await phoneNotifications.exact()).toBe(said)
  Platform.OS = os
})
