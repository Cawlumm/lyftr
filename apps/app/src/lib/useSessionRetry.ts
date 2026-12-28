import { useEffect } from 'react'
import { AppState } from 'react-native'
import { useAuthStore } from './lyftr'

// A start that could not read the sign-in (an iPhone locked at the time) looks signed out. It is read
// again each time the app comes to the front.
export function useSessionRetry() {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const { sessionUnread, isLoading, hydrate } = useAuthStore.getState()
      if (state === 'active' && sessionUnread && !isLoading) void hydrate()
    })
    return () => sub.remove()
  }, [])
}
