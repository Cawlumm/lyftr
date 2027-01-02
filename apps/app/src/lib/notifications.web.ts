// A browser has no scheduled notifications here: this only records what a phone would hold, and
// does even that only for looking at the screens (EXPO_PUBLIC_REMINDER_PREVIEW, unset in every build).
import type { AlertPermission } from '@lyftr/shared'
import type { PhoneNotification, PhoneNotifications } from './notifications.types'

const PREVIEW = process.env.EXPO_PUBLIC_REMINDER_PREVIEW
let answer: AlertPermission = PREVIEW === 'denied' ? 'denied' : 'undetermined'
const held = new Map<string, PhoneNotification>()

export const phoneNotifications: PhoneNotifications = {
  supported: () => !!PREVIEW,
  permission: async () => answer,
  ask: async () => {
    if (answer === 'undetermined') answer = 'granted'
    return answer === 'granted'
  },
  exact: async () => null,
  askExact: async () => {},
  schedule: async (one) => { held.set(one.id, one) },
  cancel: async (id) => { held.delete(id) },
  dismiss: async () => {},
  onTapped: () => () => {},
}
