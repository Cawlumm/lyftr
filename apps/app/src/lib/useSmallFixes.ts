import { useEffect } from 'react'
import { AppState } from 'react-native'
import { fixesOffered, lookForFix } from './smallFixes'

const AFTER_START_MS = 5000

// Mounted once from the root layout. After the start has settled, and when the app comes back.
export function useSmallFixes(ready: boolean) {
  useEffect(() => {
    if (!ready || !fixesOffered()) return
    const timer = setTimeout(() => { void lookForFix() }, AFTER_START_MS)
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void lookForFix() })
    return () => { clearTimeout(timer); sub.remove() }
  }, [ready])
}
