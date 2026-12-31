import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'
import { createRestAlertStore, restAlertOfferDue, type AlertPermission } from '@lyftr/shared'
import { WorkoutActivity } from '../../modules/workout-activity'
import { useWorkoutSession } from './lyftr'
import { readExact, readPermission, useNotificationPermission, usePermissionStore } from './notificationPermission'
import { phoneNotifications } from './notifications'
import { restChannel } from './restAlarm'
import { storage } from './storage'

// The buzz at the end of a rest with the app away: the person's choice and the two offers (kept on
// the phone), and the phone's own permission. The rules are in @lyftr/shared (stores/restAlert);
// the iPhone's alert itself is native and follows the lock screen card, Android's is restAlarm.ts
// (docs/guides/live-activity.md).
export const useRestAlert = createRestAlertStore(storage)

// For looking at the page and the setting in a browser, where there is no alert: `denied` shows
// the setting as it stands with the phone's permission off, anything else as not yet asked.
// Unset in every build.
const PREVIEW = process.env.EXPO_PUBLIC_REST_ALERT_PREVIEW
let previewAnswer: AlertPermission = PREVIEW === 'denied' ? 'denied' : 'undetermined'

const native = () => (Platform.OS === 'ios' && WorkoutActivity?.isSupported() ? WorkoutActivity : null)
const android = () => Platform.OS === 'android'

export const restAlertPhone = {
  /** Android, or an iPhone build with the native half. The web has no alert. */
  supported: (): boolean => android() || !!native() || !!PREVIEW,
  permission: async (): Promise<AlertPermission> => {
    if (android()) return phoneNotifications.permission().catch(() => 'denied' as const)
    const module = native()
    if (!module) return PREVIEW ? previewAnswer : 'denied'
    return module.alertPermission().catch(() => 'denied' as const)
  },
  /** The system's question. Only "Turn on" calls it. */
  ask: async (): Promise<boolean> => {
    if (android()) {
      // The system's question is being put: no offer comes after it.
      void useRestAlert.getState().setOffer('closed')
      const mode = useRestAlert.getState().mode
      const yes = await phoneNotifications.ask(restChannel(mode === 'sound' ? 'sound' : 'vibrate')).catch(() => false)
      await readPermission(restAlertPhone.permission)
      return yes
    }
    const module = native()
    if (!module) {
      if (PREVIEW) previewAnswer = 'granted'
      return !!PREVIEW
    }
    return module.askAlertPermission().catch(() => false)
  },
}

const EXACT_ASKED_KEY = 'lyftr_rest_alert_exact_asked'

/** Whether to explain exact alarms now that the alert was turned on: on Android, once, and never
 *  during a workout. True counts as asked. */
export async function restAlertExactDue(): Promise<boolean> {
  if (!android() || useRestAlert.getState().mode === 'off' || useWorkoutSession.getState().session) return false
  if (await restAlertPhone.permission() !== 'granted' || await phoneNotifications.exact().catch(() => true)) return false
  // An unreadable note counts as asked: better silent than asking twice.
  if (await storage.get(EXACT_ASKED_KEY).catch(() => '1')) return false
  // One started while the phone was answering: not asked, so it can still be, later.
  if (useWorkoutSession.getState().session) return false
  await storage.set(EXACT_ASKED_KEY, '1').catch(() => undefined)
  return true
}

/** Android's "Alarms & reminders" page. Nothing to do where it cannot be opened. */
export const openExactAlarmSettings = () => { void phoneNotifications.askExact().catch(() => undefined) }

/** Whether the offer is due at this place, as the phone stands now. */
export async function restAlertOfferNow(place: 'setup' | 'first_rest'): Promise<boolean> {
  const store = useRestAlert.getState()
  // Not while the phone has not said how far the offers went: one may already be over.
  if (!restAlertPhone.supported() || !store.offerKnown) return false
  return restAlertOfferDue(place, { supported: true, permission: await restAlertPhone.permission(), offer: store.offer, mode: store.mode })
}

/** The phone's answers, read again whenever the app comes back to the front (from its Settings, say). */
export function useAlertPermission(): { supported: boolean; permission: AlertPermission | null; late: boolean; refresh: () => void } {
  const supported = restAlertPhone.supported()
  const { permission, refresh } = useNotificationPermission(supported ? restAlertPhone.permission : undefined)
  const exact = usePermissionStore((s) => s.exact)
  useEffect(() => {
    if (!android()) return
    const look = () => { void readExact(phoneNotifications.exact) }
    look()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') look() })
    return () => sub.remove()
  }, [])
  return { supported, permission, late: android() && permission === 'granted' && exact === false, refresh }
}
