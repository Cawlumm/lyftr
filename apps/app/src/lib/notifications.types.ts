import type { AlertPermission } from '@lyftr/shared'

/** Android groups notifications by channel; its name is shown in the phone's settings. */
export interface Channel {
  id: string
  name: string
  sound?: boolean
  /** Milliseconds off and on, in turn. */
  vibrate?: number[]
}

export interface PhoneNotification {
  /** Scheduling the same id again replaces the one before. */
  id: string
  title: string
  channel: Channel
  /** The instant, in milliseconds. */
  at: number
  /** What a tap on it asks for, handed to `onTap`. */
  opens?: string
}

export interface PhoneNotifications {
  permission: () => Promise<AlertPermission>
  /** The phone's question, shown only while it has not been answered. True when the answer is yes. */
  ask: (channel: Channel) => Promise<boolean>
  schedule: (notification: PhoneNotification) => Promise<void>
  cancel: (id: string) => Promise<void>
  /** Takes a delivered one off the screen. */
  dismiss: (id: string) => Promise<void>
  /** Whether a scheduled one arrives on time. */
  exact: () => Promise<boolean>
  /** Opens the phone's page where the person allows that. */
  askExact: () => Promise<void>
  /** Calls back with what a tapped one opens: once for each tap, also for the tap that started the
   *  app. Returns the way to stop. */
  onTap: (listener: (opens: string) => void) => () => void
}
