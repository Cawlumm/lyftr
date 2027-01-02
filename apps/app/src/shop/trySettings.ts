import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import type { FreeLimits } from '@lyftr/shared'

// What the try page switches. In a store build nobody changes these and nothing reads them as a
// shop: shop/index.ts has none there.

interface TrySettings {
  /** Pretend the server is the person's own. */
  ownServer: boolean
  /** Stand over what the service says is free without Pro; null is no limits. Left out: its word. */
  limits?: FreeLimits | null
  /** The service has closed its shop. Left out: its word. */
  closed?: boolean
  /** "Change this week" on a program. */
  fit: boolean
  /** The rules read twelve made-up weeks instead of the person's own workouts. */
  history: boolean
  /** The made-up weeks stop five weeks ago. */
  away: boolean
  /** The goal plans' ways in, on Train and Home. */
  goals: boolean
}

/** For trying the limits without the service: in a store build nothing reads them. */
export const TRY_LIMITS: FreeLimits = { programs: 3, exercises: 7, scans_a_day: 3, chart_months: 3, suggestions: 3, changed_weeks: 2, muscle_map: 'week' }

const START: TrySettings = { ownServer: false, limits: undefined, closed: undefined, fit: true, history: false, away: false, goals: true }
const KEY = 'lyftr_try'

export const useTrySettings = create<TrySettings>(() => START)

let read: Promise<void> | null = null
export const loadTrySettings = () => (read ??= AsyncStorage.getItem(KEY)
  .then((raw) => { if (raw) useTrySettings.setState({ ...START, ...(JSON.parse(raw) as Partial<TrySettings>) }) })
  .catch(() => {}))

export async function setTrySettings(patch: Partial<TrySettings>): Promise<void> {
  await loadTrySettings()
  useTrySettings.setState(patch)
  await AsyncStorage.setItem(KEY, JSON.stringify(useTrySettings.getState())).catch(() => {})
}

export const resetTrySettings = () => setTrySettings(START)
