import { useCallback, useEffect, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { createRestAlertStore, restAlertOfferDue, type AlertPermission } from '@lyftr/shared'
import { WorkoutActivity } from '../../modules/workout-activity'
import { storage } from './storage'

// The buzz at the end of a rest with the app away: the person's choice and the two offers (kept on
// the phone), and the phone's own permission. The rules are in @lyftr/shared (stores/restAlert);
// the alert itself is native and follows the lock screen card (docs/guides/live-activity.md).
export const useRestAlert = createRestAlertStore(storage)

// For looking at the page and the setting in a browser, where there is no alert: `denied` shows
// the setting as it stands with the phone's permission off, anything else as not yet asked.
// Unset in every build.
const PREVIEW = process.env.EXPO_PUBLIC_REST_ALERT_PREVIEW
let previewAnswer: AlertPermission = PREVIEW === 'denied' ? 'denied' : 'undetermined'

const native = () => (Platform.OS === 'ios' && WorkoutActivity?.isSupported() ? WorkoutActivity : null)

export const restAlertPhone = {
  /** An iPhone build with the native half. Android and the web have no alert yet. */
  supported: (): boolean => !!native() || !!PREVIEW,
  permission: async (): Promise<AlertPermission> => {
    const module = native()
    if (!module) return PREVIEW ? previewAnswer : 'denied'
    return module.alertPermission().catch(() => 'denied' as const)
  },
  /** The system's question. Only "Turn on" calls it. */
  ask: async (): Promise<boolean> => {
    const module = native()
    if (!module) {
      if (PREVIEW) previewAnswer = 'granted'
      return !!PREVIEW
    }
    return module.askAlertPermission().catch(() => false)
  },
}

/** Whether the offer is due at this place, as the phone stands now. */
export async function restAlertOfferNow(place: 'setup' | 'first_rest'): Promise<boolean> {
  const store = useRestAlert.getState()
  // Not while the phone has not said how far the offers went: one may already be over.
  if (!restAlertPhone.supported() || !store.offerKnown) return false
  return restAlertOfferDue(place, { supported: true, permission: await restAlertPhone.permission(), offer: store.offer, mode: store.mode })
}

/** The phone's answer, read again whenever the app comes back to the front (from iPhone Settings, say). */
export function useAlertPermission(): { supported: boolean; permission: AlertPermission | null; refresh: () => void } {
  const supported = restAlertPhone.supported()
  const [permission, setPermission] = useState<AlertPermission | null>(null)
  const refresh = useCallback(() => {
    if (supported) void restAlertPhone.permission().then(setPermission)
  }, [supported])
  useEffect(() => {
    refresh()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh() })
    return () => sub.remove()
  }, [refresh])
  return { supported, permission, refresh }
}
