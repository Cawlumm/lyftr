import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { motionFor } from '../theme/motion'

// What the phone said since the app started; null until it says something.
let said: boolean | null = null
const listeners = new Set<() => void>()
let listening = false

function subscribe(onChange: () => void) {
  if (!listening) {
    listening = true
    AccessibilityInfo.addEventListener('reduceMotionChanged', (reduced) => {
      said = reduced
      listeners.forEach((tell) => tell())
    })
  }
  listeners.add(onChange)
  return () => { listeners.delete(onChange) }
}

// Native: the OS "Reduce Motion" setting. Reanimated reads it once at the start and holds its own
// animations to that, so an app that started with it on stays still until it is started again; switched
// on while the app runs, it counts at once.
export function useMotion() {
  const atStart = useReducedMotion()
  const now = useSyncExternalStore(subscribe, () => said)
  return motionFor(atStart || now === true)
}
