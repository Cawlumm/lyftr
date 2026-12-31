// A browser has no rest alert, and the export leaves the library out.
import type { PhoneNotifications } from './notifications.types'

export const phoneNotifications: PhoneNotifications = {
  permission: async () => 'denied',
  ask: async () => false,
  schedule: async () => {},
  cancel: async () => {},
  dismiss: async () => {},
  exact: async () => true,
  askExact: async () => {},
  onTap: () => () => {},
}
