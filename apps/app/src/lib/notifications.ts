// The phone's own notifications, for Android: the one place that knows expo-notifications (the
// iPhone's rest alert is native). Everything is scheduled on the phone; no push token is asked for
// and nothing is sent anywhere. The library is loaded on first use, so an iPhone never runs it.
import type { AlertPermission } from '@lyftr/shared'
import type { Channel, PhoneNotifications } from './notifications.types'

type Lib = typeof import('expo-notifications')

// Loading the library installs a handler of its own that shows banner and sound with the app in
// front; null takes it off in the same breath, so nothing shows there. A handler of ours answering
// "nothing" would not do: after 3 s without an answer from JavaScript the library shows the
// notification.
let loaded: Lib | null = null
function lib(): Lib {
  if (loaded) return loaded
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  loaded = require('expo-notifications') as Lib
  loaded.setNotificationHandler(null)
  return loaded
}

type Status = Awaited<ReturnType<Lib['getPermissionsAsync']>>

// Android 13 and newer answer "denied" while the question has never been put, so `canAskAgain` is
// what says whether it can be; after one refusal it still can. `status` goes before `granted`: with
// the app's notifications switched off the permission may still be held, and asking shows nothing.
const read = (s: Status): AlertPermission =>
  s.status === 'granted' ? 'granted' : s.canAskAgain && !s.granted ? 'undetermined' : 'denied'

/** How a channel sounds and vibrates is set when it is made and is then the person's. */
async function makeChannel({ id, name, sound, vibrate }: Channel): Promise<void> {
  const { setNotificationChannelAsync, AndroidImportance } = lib()
  // Below "default" importance Android neither sounds nor vibrates.
  await setNotificationChannelAsync(id, {
    name, importance: sound || vibrate ? AndroidImportance.DEFAULT : AndroidImportance.LOW,
    ...(!sound && { sound: null }), enableVibrate: !!vibrate, ...(vibrate && { vibrationPattern: vibrate }),
  })
}

export const phoneNotifications: PhoneNotifications = {
  permission: async () => read(await lib().getPermissionsAsync()),
  async ask(channel) {
    const n = lib()
    // Android 13 shows its question only once a channel exists.
    await makeChannel(channel)
    const now = read(await n.getPermissionsAsync())
    if (now !== 'undetermined') return now === 'granted'
    return read(await n.requestPermissionsAsync()) === 'granted'
  },
  async schedule(one) {
    const n = lib()
    await makeChannel(one.channel)
    await n.scheduleNotificationAsync({
      identifier: one.id,
      // Without either, the library marks the notification silent, whatever the channel says.
      content: { title: one.title, sound: !!one.channel.sound, ...(one.channel.vibrate && { vibrate: one.channel.vibrate }) },
      trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: one.at, channelId: one.channel.id },
    })
  },
  cancel: async (id) => { await lib().cancelScheduledNotificationAsync(id) },
  dismiss: async (id) => { await lib().dismissNotificationAsync(id) },
  // Android 12 and newer, and off until the person allows it from 14 on. Below 12 always true.
  exact: async () => (await lib().getExactAlarmPermissionsAsync()).granted,
  askExact: async () => { await lib().requestExactAlarmPermissionsAsync() },
}
