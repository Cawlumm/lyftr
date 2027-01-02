import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useMotion } from '../../lib/useMotion'
import { useCovered } from './covered'

// Outside a navigator (the launch screen, a part drawn on its own) there is no page to be away from.
function usePageFocused() {
  try {
    return useIsFocused()
  } catch {
    return true
  }
}

/** Whether he may move: on the page in front, the app awake, nothing over him, motion not reduced. */
export function useAlive(paused = false): boolean {
  const { reduced } = useMotion()
  const focused = usePageFocused()
  const covered = useCovered()
  const [awake, setAwake] = useState(() => AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAwake(state === 'active'))
    return () => sub.remove()
  }, [])
  return !reduced && !paused && focused && !covered && awake
}
