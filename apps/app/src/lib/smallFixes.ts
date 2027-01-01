import { create } from 'zustand'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import { useWorkoutSession } from './lyftr'
import { storage } from './storage'

// Small fixes that a store build loads by itself (docs/guides/updates.md). The library never asks on
// its own (`checkAutomatically: NEVER` in app.config.js): the one request is made here, so that the
// switch in Settings can end it. A fix is only loaded. It runs at the next start of the app, and
// nothing here may restart the app under someone.
type Tool = Pick<typeof import('expo-updates'), 'isEnabled' | 'checkForUpdateAsync' | 'fetchUpdateAsync'>

const KEY = 'small_fixes'
const GAP_MS = 4 * 60 * 60 * 1000

// Expo Go has a copy of the tool that is its own business, so it is never even loaded there. In an app
// of ours the native half says whether this build has it switched on.
let tool: Tool | null | undefined
function fixTool(): Tool | null {
  if (tool === undefined) {
    const ours = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
    const loaded = ours && !__DEV__ ? require('expo-updates') as Tool : null
    tool = loaded?.isEnabled ? loaded : null
  }
  return tool
}

export const fixesOffered = (): boolean => fixTool() !== null

// null until the phone has said. On unless it was switched off here.
export const useFixesWanted = create<{ wanted: boolean | null }>(() => ({ wanted: null }))

export async function readFixesWanted(): Promise<void> {
  if (useFixesWanted.getState().wanted !== null) return
  // A choice that cannot be read may have been "off": it stays unknown, and nothing is asked.
  const kept = await storage.get(KEY).catch(() => undefined)
  if (kept !== undefined && useFixesWanted.getState().wanted === null) useFixesWanted.setState({ wanted: kept !== 'off' })
}

export async function setFixesWanted(wanted: boolean): Promise<void> {
  useFixesWanted.setState({ wanted })
  await storage.set(KEY, wanted ? 'on' : 'off')
}

const mayAsk = () => {
  const { isHydrated, session } = useWorkoutSession.getState()
  return useFixesWanted.getState().wanted === true && isHydrated && session === null
}

let askedAt: number | null = null
let busy = false

export async function lookForFix(): Promise<void> {
  const updates = fixTool()
  if (!updates || busy) return
  busy = true
  try {
    await readFixesWanted()
    if (!mayAsk() || (askedAt !== null && Date.now() - askedAt < GAP_MS)) return
    askedAt = Date.now()
    const found = await updates.checkForUpdateAsync()
    // A fix that was taken back all the way to the store's version comes as this, not as an update.
    if (!found.isAvailable && !found.isRollBackToEmbedded) return
    // Asked again: the switch or a workout may have come in between.
    if (!mayAsk()) { askedAt = null; return }
    await updates.fetchUpdateAsync()
  } catch {
    // No signal, or no answer: the app is complete without it, and asks again another time.
  } finally {
    busy = false
  }
}
