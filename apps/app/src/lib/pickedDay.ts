import { useEffect } from 'react'
import { create } from 'zustand'
import { useAuthStore, useServerStore } from './lyftr'
import { storage } from './storage'

// The day someone chose for their next workout, on this phone. It is about the one after `after`, the
// last day they had trained: once they train again it says nothing, and neither does a day gone by.
export const PICKED_DAY_KEY = 'lyftr_picked_day'

interface Picked { owner: string; day: string; after: string }

const isPicked = (v: unknown): v is Picked => {
  const p = v as Picked | null
  return typeof p?.owner === 'string' && typeof p.day === 'string' && typeof p.after === 'string'
}

const usePicked = create<{ picked: Picked | null }>(() => ({ picked: null }))

let read = false
async function readOnce() {
  if (read) return
  read = true
  try {
    const kept: unknown = JSON.parse((await storage.get(PICKED_DAY_KEY)) ?? 'null')
    if (isPicked(kept)) usePicked.setState((s) => (s.picked ? s : { picked: kept }))
  } catch {
    // An unreadable day is no day.
  }
}

/** Forgets what is held in memory; the note in storage goes with the owner's others. */
export const forgetPickedDay = () => usePicked.setState({ picked: null })

export function usePickedDay(trained: readonly string[], today: string): { picked: string; pick: (day: string) => void } {
  const user = useAuthStore((s) => s.user?.id)
  const server = useServerStore((s) => s.serverUrl)
  const owner = `${user}@${server}`
  const after = trained.reduce((a, b) => (b > a ? b : a), '')
  const held = usePicked((s) => s.picked)
  useEffect(() => { void readOnce() }, [])
  return {
    picked: held && held.owner === owner && held.after === after && held.day >= today ? held.day : '',
    pick: (day) => {
      const picked = { owner, day, after }
      usePicked.setState({ picked })
      storage.set(PICKED_DAY_KEY, JSON.stringify(picked)).catch(() => {})
    },
  }
}
