// The phone's own notifications, on iOS and Android: the one place that knows expo-notifications.
// Everything is scheduled on the phone; no push token is asked for and nothing is sent anywhere.
// The library is loaded on first use, so a build that never asks never runs it.
import { Platform } from 'react-native'
import type { NotificationTriggerInput } from 'expo-notifications'
import type { AlertPermission } from '@lyftr/shared'
import type { Channel, PhoneNotification, PhoneNotifications } from './notifications.types'

type Lib = typeof import('expo-notifications')

// Loading the library installs a handler of its own that shows banner and sound with the app in
// front; null takes it off in the same breath, so the native half shows nothing there, as before the
// library. A handler of ours answering "nothing" would not do: after 3 s without an answer from
// JavaScript the library shows the notification.
let loaded: Lib | null = null
function lib(): Lib {
  if (loaded) return loaded
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  loaded = require('expo-notifications') as Lib
  loaded.setNotificationHandler(null)
  return loaded
}

type Status = Awaited<ReturnType<Lib['getPermissionsAsync']>>

// iOS: 3 is provisional and 4 ephemeral; both deliver.
const read = (s: Status): AlertPermission =>
  s.granted || s.ios?.status === 3 || s.ios?.status === 4 ? 'granted' : s.status === 'undetermined' ? 'undetermined' : 'denied'

/** Android: how a channel sounds and vibrates is set when it is made and is then the person's. */
async function makeChannel({ id, name, sound, vibrate }: Channel): Promise<void> {
  const { setNotificationChannelAsync, AndroidImportance } = lib()
  // Below "default" importance Android neither sounds nor vibrates.
  await setNotificationChannelAsync(id, {
    name, importance: sound || vibrate ? AndroidImportance.DEFAULT : AndroidImportance.LOW,
    ...(!sound && { sound: null }), enableVibrate: !!vibrate, ...(vibrate && { vibrationPattern: vibrate }),
  })
}

function trigger(n: PhoneNotification): NotificationTriggerInput {
  const { SchedulableTriggerInputTypes: kind } = lib()
  const channelId = n.channel.id
  if ('at' in n) return { type: kind.DATE, date: n.at, channelId }
  const [year, month, day] = n.day.split('-').map(Number)
  const [hour, minute] = n.time.split(':').map(Number)
  // iPhone: a calendar time, as the rest alert uses. Android has none, only an instant.
  return Platform.OS === 'ios'
    ? { type: kind.CALENDAR, year, month, day, hour, minute, second: 0 }
    : { type: kind.DATE, date: new Date(year, month - 1, day, hour, minute), channelId }
}

export const phoneNotifications: PhoneNotifications = {
  supported: () => true,
  permission: async () => read(await lib().getPermissionsAsync()),
  async ask(channel) {
    const n = lib()
    // Android 13 shows its question only once a channel exists.
    if (Platform.OS === 'android') await makeChannel(channel)
    const now = read(await n.getPermissionsAsync())
    if (now !== 'undetermined') return now === 'granted'
    // Sound is asked for too: there is one question per app, and the rest alert needs the sound.
    return read(await n.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })) === 'granted'
  },
  async exact() {
    if (Platform.OS !== 'android') return null
    const { granted, canAskAgain } = await lib().getExactAlarmPermissionsAsync()
    // "No" and not to be asked for: the build does not declare it (the APK on GitHub).
    return granted || (canAskAgain ? false : null)
  },
  askExact: async () => { await lib().requestExactAlarmPermissionsAsync() },
  async schedule(one) {
    const n = lib()
    if (Platform.OS === 'android') await makeChannel(one.channel)
    await n.scheduleNotificationAsync({
      identifier: one.id,
      // Without either, the library marks the notification silent, whatever the channel says.
      content: { title: one.title, sound: !!one.channel.sound, ...(one.channel.vibrate && { vibrate: one.channel.vibrate }) },
      trigger: trigger(one),
    })
  },
  cancel: async (id) => { await lib().cancelScheduledNotificationAsync(id) },
  dismiss: async (id) => { await lib().dismissNotificationAsync(id) },
  onTapped(tapped) {
    const n = lib()
    // The tap that opened the app, then any while it runs.
    const open = (r: ReturnType<typeof n.getLastNotificationResponse>) => {
      const id = r?.notification?.request.identifier
      if (!id) return
      n.clearLastNotificationResponse()
      tapped(id)
    }
    // A response the library cannot read opens nothing.
    try { open(n.getLastNotificationResponse()) } catch { /* nothing to open */ }
    const sub = n.addNotificationResponseReceivedListener(open)
    return () => sub.remove()
  },
}
