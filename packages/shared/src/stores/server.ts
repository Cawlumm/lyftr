import { create } from 'zustand'
import { StorageAdapter, STORAGE_KEYS } from '../storage'
import { normalizeServerUrl } from '../utils/serverUrl'

export type ServerChoice = 'cloud' | 'self'

export interface ServerStore {
  serverUrl: string // effective URL: the user's own, else the default ('' = same-origin backend)
  isHydrated: boolean
  defaultServerUrl: string // readonly by convention; '' when no cloud is offered
  cloudOffered: boolean
  choice: ServerChoice
  lastOwnUrl: string
  hydrate: () => Promise<void>
  setServerUrl: (url: string) => Promise<void>
  chooseCloud: () => Promise<void>
  chooseSelfHosted: () => void
}

type ServerState = Pick<ServerStore, 'serverUrl' | 'defaultServerUrl' | 'cloudOffered' | 'choice'>

export const ownServerUrl = (s: ServerState): string =>
  s.cloudOffered && s.serverUrl === s.defaultServerUrl ? '' : s.serverUrl

export const needsOwnServerUrl = (s: ServerState): boolean =>
  s.cloudOffered && s.choice === 'self' && s.serverUrl === s.defaultServerUrl

// Factory — bind to a platform storage adapter. `serverUrl` is loaded via hydrate()
// at startup and persisted on change. normalizeServerUrl rejects scheme-less/garbage
// input by returning '' (the caller surfaces the error). `defaultServerUrl` is the
// validated cloud address (see cloudServerUrl); only the user's own URL is ever stored.
export function createServerStore(storage: StorageAdapter, opts: { defaultServerUrl?: string } = {}) {
  const defaultServerUrl = opts.defaultServerUrl ?? ''
  const cloudOffered = defaultServerUrl !== ''
  const initialChoice: ServerChoice = cloudOffered ? 'cloud' : 'self'

  return create<ServerStore>((set, get) => ({
    serverUrl: defaultServerUrl,
    isHydrated: false,
    defaultServerUrl,
    cloudOffered,
    choice: initialChoice,
    lastOwnUrl: '',

    hydrate: async () => {
      const raw = await storage.get(STORAGE_KEYS.serverUrl)
      // With a cloud offered, read the value the way the client will (it normalizes, and falls
      // back to the default), so the sheet can never show one server while requests go to another.
      const stored = cloudOffered && raw ? normalizeServerUrl(raw) : raw
      if (stored && stored !== defaultServerUrl) set({ serverUrl: stored, choice: 'self', isHydrated: true })
      else set({ serverUrl: defaultServerUrl, choice: initialChoice, isHydrated: true })
    },

    setServerUrl: async (url: string) => {
      const normalized = normalizeServerUrl(url)
      if (cloudOffered && normalized === defaultServerUrl) {
        await get().chooseCloud()
        return
      }
      if (normalized) {
        await storage.set(STORAGE_KEYS.serverUrl, normalized)
        set({ serverUrl: normalized, choice: 'self', lastOwnUrl: normalized })
      } else {
        await storage.remove(STORAGE_KEYS.serverUrl)
        set({ serverUrl: defaultServerUrl })
      }
    },

    chooseCloud: async () => {
      if (!cloudOffered) return
      await storage.remove(STORAGE_KEYS.serverUrl)
      set((s) => ({
        serverUrl: defaultServerUrl,
        choice: 'cloud',
        lastOwnUrl: ownServerUrl(s) || s.lastOwnUrl,
      }))
    },

    chooseSelfHosted: () => set({ choice: 'self' }),
  }))
}
