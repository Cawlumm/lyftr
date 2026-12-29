import { useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import { useAuthStore } from './lyftr'

// Sign-in stays mounted under Create account opened from it, so an error shown on one
// screen would still be showing on the other, or again on the way back. Each screen gives the setter of
// its own local error (stable, so the effect runs on focus only) and this clears both.
export function useClearAuthErrorOnFocus(setLocalError: (error: null) => void) {
  const clearError = useAuthStore((s) => s.clearError)
  useFocusEffect(
    useCallback(() => {
      clearError()
      setLocalError(null)
    }, [clearError, setLocalError]),
  )
}
