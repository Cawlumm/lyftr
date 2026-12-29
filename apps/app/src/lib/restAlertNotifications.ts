import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { i18n, type RestAlertMode } from '@lyftr/shared'

const REST_ALERT_DATA = 'lyftr-rest-alert'
const VIBRATE_CHANNEL = 'lyftr-rest-vibrate'
const SOUND_CHANNEL = 'lyftr-rest-sound'

export interface RestAlertNotificationState {
  restEndsAt: number | null
  restPausedRemainingMs: number | null
  mode: RestAlertMode
}

export const restAlertNotificationsSupported = () => Platform.OS === 'android'

export async function restAlertNotificationPermission(): Promise<'undetermined' | 'granted' | 'denied'> {
  const permission = await Notifications.getPermissionsAsync()
  if (permission.granted) return 'granted'
  return permission.canAskAgain ? 'undetermined' : 'denied'
}

export async function askRestAlertNotificationPermission(): Promise<boolean> {
  const permission = await Notifications.requestPermissionsAsync()
  return permission.granted
}

async function removeRestAlerts() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  await Promise.all(scheduled
    .filter((request) => request.content.data?.[REST_ALERT_DATA] === true)
    .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)))
}

async function setChannel(mode: RestAlertMode) {
  const channelId = mode === 'sound' ? SOUND_CHANNEL : VIBRATE_CHANNEL
  await Notifications.setNotificationChannelAsync(channelId, {
    name: mode === 'sound' ? 'Rest timer with sound' : 'Rest timer',
    // MAX is 7 in expo-notifications. Referencing the numeric enum keeps the Android-only
    // export out of web's namespace analysis while preserving the SDK's type.
    importance: 7 as Notifications.AndroidImportance,
    sound: mode === 'sound' ? 'default' : null,
    enableVibrate: true,
    vibrationPattern: [0, 250, 150, 250],
  })
  return channelId
}

async function syncNow(state: RestAlertNotificationState) {
  if (!restAlertNotificationsSupported()) return
  await removeRestAlerts()
  const endsAt = state.restEndsAt
  if (state.mode === 'off' || state.restPausedRemainingMs != null || endsAt == null || endsAt <= Date.now()) return
  const channelId = await setChannel(state.mode)
  await Notifications.scheduleNotificationAsync({
    content: {
      title: i18n.t('workouts.rest.label.over') as string,
      data: { [REST_ALERT_DATA]: true },
      sound: state.mode === 'sound' ? 'default' : false,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(endsAt),
      channelId,
    },
  })
}

// Store subscriptions can report a rest start, a pause and a mode change in adjacent ticks.
// Keep one serialized latest-state queue so an old async cancellation never removes the new alert.
let queued: RestAlertNotificationState | null | undefined
let draining = false
async function drain() {
  while (queued !== undefined) {
    const state = queued
    queued = undefined
    if (state) await syncNow(state).catch(() => undefined)
    else await removeRestAlerts().catch(() => undefined)
  }
  draining = false
}

export function syncRestAlertNotification(state: RestAlertNotificationState) {
  if (!restAlertNotificationsSupported()) return
  queued = state
  if (!draining) {
    draining = true
    void drain()
  }
}

export function stopRestAlertNotifications() {
  if (!restAlertNotificationsSupported()) return
  queued = null
  if (!draining) {
    draining = true
    void drain()
  }
}
