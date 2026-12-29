import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { syncRestAlertNotification } from './restAlertNotifications'

jest.mock('expo-notifications', () => ({
  AndroidImportance: { MAX: 7 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  scheduleNotificationAsync: jest.fn(async () => 'rest-alert-id'),
}))

const notification = Notifications as jest.Mocked<typeof Notifications>

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('Android rest alerts', () => {
  const originalPlatform = Platform.OS
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' })
    jest.clearAllMocks()
  })

  afterEach(() => Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform }))

  it('schedules a vibrating notification for a running rest', async () => {
    const endsAt = Date.now() + 90_000
    syncRestAlertNotification({ restEndsAt: endsAt, restPausedRemainingMs: null, mode: 'vibrate' })
    await settle()

    expect(notification.setNotificationChannelAsync).toHaveBeenCalledWith('lyftr-rest-vibrate', expect.objectContaining({ sound: null, enableVibrate: true }))
    expect(notification.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({ sound: false, data: { 'lyftr-rest-alert': true } }),
      trigger: expect.objectContaining({ date: new Date(endsAt), channelId: 'lyftr-rest-vibrate' }),
    }))
  })

  it('removes the alert while paused or when alerts are off', async () => {
    syncRestAlertNotification({ restEndsAt: Date.now() + 90_000, restPausedRemainingMs: 10_000, mode: 'sound' })
    await settle()
    expect(notification.scheduleNotificationAsync).not.toHaveBeenCalled()

    syncRestAlertNotification({ restEndsAt: Date.now() + 90_000, restPausedRemainingMs: null, mode: 'off' })
    await settle()
    expect(notification.scheduleNotificationAsync).not.toHaveBeenCalled()
  })
})
