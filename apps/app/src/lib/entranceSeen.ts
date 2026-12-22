import { useEffect } from 'react'
import { storage } from './storage'

// The mascot's entrance plays once on a device, to someone who is signed out. Sign-out leaves this alone.
const KEY = 'entrance_seen'

/** A read that fails counts as seen: better never than every time. */
export const readEntranceSeen = (): Promise<boolean> => storage.get(KEY).then((v) => v !== null, () => true)

export const markEntranceSeen = () => {
  storage.set(KEY, '1').catch(() => {})
}

/** Someone who is signed in knows him: after signing out they are not introduced again. */
export function useEntranceSeenWhenSignedIn(signedIn: boolean) {
  useEffect(() => {
    if (signedIn) markEntranceSeen()
  }, [signedIn])
}
