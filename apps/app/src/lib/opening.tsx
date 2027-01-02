import { useEffect, type ReactNode } from 'react'
import * as SplashScreen from 'expo-splash-screen'

// The app opens in one step: the native splash stays until the first page is drawn, with the mascot in
// it where that page is Home, and what comes before (reading the phone, the settings, Home's data)
// happens behind it. A slow network does not hold it for longer than this; then whatever is there shows.
export const OPENING_MS = 3000

let opened = false

/** The first page is there. One frame more, so that it has been drawn. */
export function openingDone(): void {
  if (opened) return
  opened = true
  requestAnimationFrame(() => { SplashScreen.hideAsync().catch(() => {}) })
}

/** For the root: the longest the splash may stay. */
export function useOpeningLimit(): void {
  useEffect(() => {
    const id = setTimeout(openingDone, OPENING_MS)
    return () => clearTimeout(id)
  }, [])
}

/** A screen of the root stack that is not the first page itself: the tabs hold it, and the others only send
 *  on to it. */
export const waitsForPage = (name: string) => name === '(tabs)' || name === '+not-found' || name.startsWith('(legacy)')

/** Round a navigator's screens: the first page drawn ends the opening, except those that `wait`, which
 *  hold others or say themselves when they are ready. */
export function FirstPage({ wait, children }: { wait: boolean; children: ReactNode }) {
  useEffect(() => { if (!wait) openingDone() }, [wait])
  return <>{children}</>
}

/** Test seam. */
export const resetOpening = () => { opened = false }
