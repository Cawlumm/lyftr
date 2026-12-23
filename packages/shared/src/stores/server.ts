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
  /** On the public demo: `serverUrl` is the demo's, and `homeUrl` is what leaving goes back to. */
  demo: boolean
  homeUrl: string
  enterDemo: () => Promise<void>
  leaveDemo: () => Promise<void>
  hydrate: () => Promise<void>
  setServerUrl: (url: string) => Promise<void>
  chooseCloud: () => Promise<void>
  chooseSelfHosted: () => void
}

type ServerState = Pick<ServerStore, 'serverUrl' | 'defaultServerUrl' | 'cloudOffered' | 'choice'>
  & Partial<Pick<ServerStore, 'demo' | 'homeUrl'>>

// The demo is a name, never an address: while on it these two read the server to go back to.
const atHome = (s: ServerState): string => (s.demo ? s.homeUrl ?? '' : s.serverUrl)

export const ownServerUrl = (s: ServerState): string =>
  s.cloudOffered && atHome(s) === s.defaultServerUrl ? '' : atHome(s)

export const needsOwnServerUrl = (s: ServerState): boolean =>
  s.cloudOffered && s.choice === 'self' && atHome(s) === s.defaultServerUrl

// Factory — bind to a platform storage adapter. `serverUrl` is loaded via hydrate()
// at startup and persisted on change. normalizeServerUrl rejects scheme-less/garbage
// input by returning '' (the caller surfaces the error). `defaultServerUrl` is the
// validated cloud address (see cloudServerUrl); only the user's own URL is ever stored.
// `demoUrl` is the public demo ('' = none); the client must be given the same value.
export function createServerStore(storage: StorageAdapter, opts: { defaultServerUrl?: string; demoUrl?: string } = {}) {
  const demoUrl = opts.demoUrl ?? ''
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
    demo: false,
    homeUrl: '',

    enterDemo: async () => {
      if (!demoUrl || get().demo) return
      await storage.set(STORAGE_KEYS.demo, '1')
      set((s) => ({ demo: true, homeUrl: s.serverUrl, serverUrl: demoUrl }))
    },

    leaveDemo: async () => {
      if (!get().demo) return
      await storage.remove(STORAGE_KEYS.demo)
      set((s) => ({ demo: false, serverUrl: s.homeUrl, homeUrl: '' }))
    },

    hydrate: async () => {
      const raw = await storage.get(STORAGE_KEYS.serverUrl)
      // With a cloud offered, read the value the way the client will (it normalizes, and falls
      // back to the default), so the sheet can never show one server while requests go to another.
      const stored = cloudOffered && raw ? normalizeServerUrl(raw) : raw
      const own = stored && stored !== defaultServerUrl ? stored : ''
      const home = own || defaultServerUrl
      const demo = !!demoUrl && !!(await storage.get(STORAGE_KEYS.demo))
      set({ serverUrl: demo ? demoUrl : home, homeUrl: demo ? home : '', demo, choice: own ? 'self' : initialChoice, isHydrated: true })
    },

    setServerUrl: async (url: string) => {
      await get().leaveDemo()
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
      await get().leaveDemo()
      await storage.remove(STORAGE_KEYS.serverUrl)
      set((s) => ({
        serverUrl: defaultServerUrl,
        choice: 'cloud',
        lastOwnUrl: ownServerUrl(s) || s.lastOwnUrl,
      }))
    },

    chooseSelfHosted: () => {
      void get().leaveDemo()
      set({ choice: 'self' })
    },
  }))
}
