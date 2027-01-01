import { useSyncExternalStore } from 'react'
import { loadKit } from './loadKit.web'
import type { Kit } from './useKit'

type State = { kit: Kit | null; waiting: boolean }

// In the browser the figures come with the first screen that shows one, not with the first page.
let state: State = { kit: null, waiting: true }
let asked = false
const listeners = new Set<() => void>()
const settle = (next: State) => { state = next; listeners.forEach((l) => l()) }

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (!asked) {
    asked = true
    // Without them the photos stand in, until the next visit asks again.
    loadKit().then((kit) => settle({ kit, waiting: false }), () => { asked = false; settle({ kit: null, waiting: false }) })
  }
  return () => { listeners.delete(listener) }
}

export const useKit = () => useSyncExternalStore(subscribe, () => state, () => state)
