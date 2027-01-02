import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'

/** False while this screen is behind another or the app is in the background. */
export function useInFront() {
  const [focused, setFocused] = useState(true)
  useFocusEffect(useCallback(() => {
    setFocused(true)
    return () => setFocused(false)
  }, []))
  const [active, setActive] = useState(() => AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state !== 'background'))
    return () => sub.remove()
  }, [])
  return focused && active
}
