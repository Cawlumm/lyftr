import { useCallback, useEffect, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { createRestAlertStore, restAlertOfferDue, type AlertPermission } from '@lyftr/shared'
import { WorkoutActivity } from '../../modules/workout-activity'
import { readPermission, useNotificationPermission } from './notificationPermission'
import { phoneNotifications } from './notifications'
import { restChannel } from './restAlarm'
import { storage } from './storage'

// The buzz at the end of a rest with the app away: the person's choice and the two offers (kept on
// the phone), and the phone's own permission. The rules are in @lyftr/shared (stores/restAlert);
// the iPhone's alert itself is native and follows the lock screen card, Android's is restAlarm.ts
// (docs/guides/live-activity.md).
// Before choices were kept, only "Turn on" could have given an iPhone's permission.
export const useRestAlert = createRestAlertStore(storage, async () => {
  const module = native()
  return !!module && await module.alertPermission() === 'granted'
})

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
    // Pressing "Turn on" is the choice, whatever the system then says.
    const { chosen, mode: picked, setMode } = useRestAlert.getState()
    if (!chosen) await setMode(picked)
    if (android()) {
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

/** Whether the alert comes at the very moment (notifications.types.ts), read again on coming back. */
export function useExactAlert(): { exact: boolean | null; ask: () => void } {
  const [exact, setExact] = useState<boolean | null>(null)
  const read = useCallback(() => { phoneNotifications.exact().then(setExact, () => {}) }, [])
  useEffect(() => {
    if (!android()) return
    read()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') read() })
    return () => sub.remove()
  }, [read])
  return { exact, ask: () => { phoneNotifications.askExact().then(read, () => {}) } }
}

/** Whether the offer is due at this place, as the phone stands now. */
export async function restAlertOfferNow(place: 'setup' | 'first_rest'): Promise<boolean> {
  const store = useRestAlert.getState()
  // Not while the phone has not said how far the offers went: one may already be over.
  if (!restAlertPhone.supported() || !store.offerKnown) return false
  return restAlertOfferDue(place, { supported: true, permission: await restAlertPhone.permission(), offer: store.offer, mode: store.mode, chosen: store.chosen })
}

/** The phone's answer, read again whenever the app comes back to the front (from its Settings, say). */
export function useAlertPermission(): { supported: boolean; permission: AlertPermission | null; refresh: () => void } {
  const supported = restAlertPhone.supported()
  return { supported, ...useNotificationPermission(supported ? restAlertPhone.permission : undefined) }
}
