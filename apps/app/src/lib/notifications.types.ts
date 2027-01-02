import type { AlertPermission } from '@lyftr/shared'

/** Android groups notifications by channel; its name is shown in the phone's settings. */
export interface Channel {
  id: string
  name: string
  sound?: boolean
  /** Milliseconds off and on, in turn. */
  vibrate?: number[]
}

/** When: the day (YYYY-MM-DD) and clock time (HH:MM) as the phone reads them, or an instant. */
export type PhoneNotification = {
  /** Scheduling the same id again replaces the one before. */
  id: string
  title: string
  channel: Channel
} & ({ day: string; time: string } | { at: number })

export interface PhoneNotifications {
  supported: () => boolean
  permission: () => Promise<AlertPermission>
  /** The phone's question, shown only while it has not been answered. True when the answer is yes. */
  ask: (channel: Channel) => Promise<boolean>
  /** Whether one arrives at its very moment. Null: this build cannot ask for that, or it is no Android phone. */
  exact: () => Promise<boolean | null>
  /** Opens the phone's own page for it. Done when the person comes back. */
  askExact: () => Promise<void>
  schedule: (notification: PhoneNotification) => Promise<void>
  cancel: (id: string) => Promise<void>
  /** Takes a delivered one off the screen. */
  dismiss: (id: string) => Promise<void>
  /** The id of a tapped notification, the one that opened the app included. Returns the unsubscribe. */
  onTapped: (tapped: (id: string) => void) => () => void
}
