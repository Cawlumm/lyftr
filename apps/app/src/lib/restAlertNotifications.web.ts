export interface RestAlertNotificationState {
  restEndsAt: number | null
  restPausedRemainingMs: number | null
  mode: import('@lyftr/shared').RestAlertMode
}

export const restAlertNotificationsSupported = () => false
export async function restAlertNotificationPermission(): Promise<'undetermined' | 'granted' | 'denied'> { return 'denied' }
export async function askRestAlertNotificationPermission(): Promise<boolean> { return false }
export function syncRestAlertNotification(_state: RestAlertNotificationState) {}
export function stopRestAlertNotifications() {}