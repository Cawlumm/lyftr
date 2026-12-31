import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { useWorkoutSession } from './lyftr'
import { phoneNotifications } from './notifications'
import { REST_OPENS } from './restAlarm'

/** A tap on Android's rest alert opens the running workout, the way the bar's plate does. With no
 *  workout running any more it only opens the app. Mounted with the app's own pages, so a tap that
 *  started the app waits for them and for the workout to be read from the phone. */
export function useRestAlertTap(): void {
  // The hook's router, not the shared one: that throws until the first render is done.
  const router = useRouter()
  const read = useWorkoutSession((s) => s.isHydrated)
  useEffect(() => {
    if (!read || Platform.OS !== 'android') return
    return phoneNotifications.onTap((opens) => {
      const { session, openGym } = useWorkoutSession.getState()
      if (opens !== REST_OPENS || !session) return
      openGym()
      router.navigate(REST_OPENS)
    })
  }, [read, router])
}
