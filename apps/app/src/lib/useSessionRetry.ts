import { useEffect } from 'react'
import { AppState } from 'react-native'
import { useAuthStore } from './lyftr'

// A start that could not read the sign-in (an iPhone locked at the time) looks signed out. It is read
// again each time the app comes to the front, and once at once when it was opened while that first read failed.
export function useSessionRetry() {
  useEffect(() => {
    const again = (state: string | null | undefined) => {
      const { sessionUnread, isLoading, hydrate } = useAuthStore.getState()
      if (state === 'active' && sessionUnread && !isLoading) void hydrate()
    }
    const sub = AppState.addEventListener('change', again)
    // Only the change to unread: a read that fails again leaves it as it was, so this cannot loop.
    const stop = useAuthStore.subscribe((now, before) => { if (now.sessionUnread && !before.sessionUnread) again(AppState.currentState) })
    return () => { sub.remove(); stop() }
  }, [])
}
