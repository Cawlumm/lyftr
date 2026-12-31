import * as library from 'expo-notifications'
import appJson from '../../app.json'
import { phoneNotifications } from './notifications'

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  getExactAlarmPermissionsAsync: jest.fn(),
  requestExactAlarmPermissionsAsync: jest.fn(async () => ({ granted: false })),
  SchedulableTriggerInputTypes: { DATE: 'date' },
  AndroidImportance: { LOW: 2, DEFAULT: 3 },
}))

const lib = jest.mocked(library)
const channel = { id: 'c', name: 'C' }
const answer = (granted: boolean, status: string, canAskAgain = true) => ({ granted, status, canAskAgain }) as Awaited<ReturnType<typeof library.getPermissionsAsync>>

afterEach(() => { lib.requestPermissionsAsync.mockClear() })

// First: the library is loaded once.
it('takes off the handler the library installs when it is loaded', async () => {
  await phoneNotifications.schedule({ id: 'a', title: 'T', at: 1000, channel })
  expect(lib.setNotificationHandler.mock.calls).toEqual([[null]])
})

it('puts what a tap opens in the content', async () => {
  await phoneNotifications.schedule({ id: 'a', title: 'T', at: 1000, channel, opens: '/x' })
  expect(lib.scheduleNotificationAsync).toHaveBeenLastCalledWith(expect.objectContaining({ content: { title: 'T', sound: false, data: { opens: '/x' } } }))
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

// What NotificationPermissionsModule.kt answers in each state: Android 13 and newer say "denied"
// while the question has never been put, so `canAskAgain` is what tells.
it.each<[string, Parameters<typeof answer>, string]>([
  ['never asked', [false, 'denied', true], 'undetermined'],
  ['refused once', [false, 'denied', true], 'undetermined'],
  ['refused twice', [false, 'denied', false], 'denied'],
  ['switched off in settings, permission taken back', [false, 'denied', true], 'undetermined'],
  ['switched off in settings, permission still held', [true, 'denied', true], 'denied'],
  ['off before Android 13', [false, 'denied', false], 'denied'],
  ['allowed', [true, 'granted', true], 'granted'],
])('reads %s', async (_, given, expected) => {
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(...given))
  expect(await phoneNotifications.permission()).toBe(expected)
})

it('puts the question to a phone that was never asked', async () => {
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(false, 'denied', true))
  lib.requestPermissionsAsync.mockResolvedValueOnce(answer(true, 'granted'))
  expect(await phoneNotifications.ask(channel)).toBe(true)
  expect(lib.requestPermissionsAsync).toHaveBeenCalled()
})

it('does not ask once the phone will not show the question', async () => {
  lib.getPermissionsAsync.mockResolvedValueOnce(answer(false, 'denied', false))
  expect(await phoneNotifications.ask(channel)).toBe(false)
  expect(lib.requestPermissionsAsync).not.toHaveBeenCalled()
})

it('reads and asks for exact alarms through the library', async () => {
  lib.getExactAlarmPermissionsAsync.mockResolvedValueOnce({ granted: false } as never)
  expect(await phoneNotifications.exact()).toBe(false)
  await phoneNotifications.askExact()
  expect(lib.requestExactAlarmPermissionsAsync).toHaveBeenCalled()
})

it('declares the exact alarm the person allows, not the one Play keeps for clocks', () => {
  expect(appJson.expo.android.permissions).toContain('android.permission.SCHEDULE_EXACT_ALARM')
  expect(appJson.expo.android.permissions).not.toContain('android.permission.USE_EXACT_ALARM')
})

// Without the option prebuild writes aps-environment, the push entitlement, into the iPhone app.
it('keeps the push entitlement out of the iPhone build', () => {
  expect(appJson.expo.plugins).toContainEqual(['expo-notifications', expect.objectContaining({ enableRemoteNotifications: false })])
})
