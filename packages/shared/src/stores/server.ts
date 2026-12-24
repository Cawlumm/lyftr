import { create } from 'zustand'
import { StorageAdapter, STORAGE_KEYS } from '../storage'
import { normalizeServerUrl } from '../utils/serverUrl'

export type ServerChoice = 'cloud' | 'self'

/** Who owns what is kept for the phone's own data. 'phone' is no web address, so nothing kept
 *  under it can be sent to a server. User id 0 means "nobody" elsewhere (editQueues). */
export const PHONE_OWNER = { user_id: 1, server_url: 'phone' } as const

export interface ServerStore {
  serverUrl: string // effective URL: the user's own, else the default ('' = same-origin backend)
  isHydrated: boolean
  defaultServerUrl: string // readonly by convention; '' when no cloud is offered
  cloudOffered: boolean
  choice: ServerChoice
  lastOwnUrl: string
  /** The phone answers: `serverUrl` is PHONE_OWNER's, and `homeUrl` is what leaving goes back to. */
  phone: boolean
  homeUrl: string
  enterPhone: () => void
  leavePhone: () => void
  /** Whether the client has somewhere to send a request. */
  hasAddress: () => Promise<boolean>
  hydrate: () => Promise<void>
  setServerUrl: (url: string) => Promise<void>
  chooseCloud: () => Promise<void>
  chooseSelfHosted: () => void
}

type ServerState = Pick<ServerStore, 'serverUrl' | 'defaultServerUrl' | 'cloudOffered' | 'choice'>
  & Partial<Pick<ServerStore, 'phone' | 'homeUrl'>>

// The phone is no address: while it answers, these two read the server to go back to.
const atHome = (s: ServerState): string => (s.phone ? s.homeUrl ?? '' : s.serverUrl)

export const ownServerUrl = (s: ServerState): string =>
  s.cloudOffered && atHome(s) === s.defaultServerUrl ? '' : atHome(s)

export const needsOwnServerUrl = (s: ServerState): boolean =>
  s.cloudOffered && s.choice === 'self' && atHome(s) === s.defaultServerUrl

// Factory — bind to a platform storage adapter. `serverUrl` is loaded via hydrate()
// at startup and persisted on change. normalizeServerUrl rejects scheme-less/garbage
// input by returning '' (the caller surfaces the error). `defaultServerUrl` is the
// validated cloud address (see cloudServerUrl); only the user's own URL is ever stored.
export function createServerStore(storage: StorageAdapter, opts: { defaultServerUrl?: string } = {}) {
  const defaultServerUrl = opts.defaultServerUrl ?? ''
  const cloudOffered = defaultServerUrl !== ''
  const initialChoice: ServerChoice = cloudOffered ? 'cloud' : 'self'

  // The server's address. While the phone answers it waits in `homeUrl`, and `serverUrl` stays put.
  const at = (s: Pick<ServerStore, 'phone'>, url: string) => (s.phone ? { homeUrl: url } : { serverUrl: url })

  return create<ServerStore>((set, get) => ({
    serverUrl: defaultServerUrl,
    isHydrated: false,
    defaultServerUrl,
    cloudOffered,
    choice: initialChoice,
    lastOwnUrl: '',
    phone: false,
    homeUrl: '',

    enterPhone: () => set((s) => (s.phone ? s : { phone: true, homeUrl: s.serverUrl, serverUrl: PHONE_OWNER.server_url })),

    leavePhone: () => set((s) => (s.phone ? { phone: false, serverUrl: s.homeUrl, homeUrl: '' } : s)),

    // As the client resolves it (client.ts).
    hasAddress: async () => {
      const raw = await storage.get(STORAGE_KEYS.serverUrl)
      return !!((raw ? normalizeServerUrl(raw) : '') || defaultServerUrl)
    },

    hydrate: async () => {
      const raw = await storage.get(STORAGE_KEYS.serverUrl)
      // With a cloud offered, read the value the way the client will (it normalizes, and falls
      // back to the default), so the sheet can never show one server while requests go to another.
      const stored = cloudOffered && raw ? normalizeServerUrl(raw) : raw
      // The sign-in store may have handed over to the phone before this read came back.
      if (stored && stored !== defaultServerUrl) set((s) => ({ ...at(s, stored), choice: 'self', isHydrated: true }))
      else set((s) => ({ ...at(s, defaultServerUrl), choice: initialChoice, isHydrated: true }))
    },

    setServerUrl: async (url: string) => {
      const normalized = normalizeServerUrl(url)
      if (cloudOffered && normalized === defaultServerUrl) {
        await get().chooseCloud()
        return
      }
      if (normalized) {
        await storage.set(STORAGE_KEYS.serverUrl, normalized)
        set((s) => ({ ...at(s, normalized), choice: 'self', lastOwnUrl: normalized }))
      } else {
        await storage.remove(STORAGE_KEYS.serverUrl)
        set((s) => at(s, defaultServerUrl))
      }
    },

    chooseCloud: async () => {
      if (!cloudOffered) return
      await storage.remove(STORAGE_KEYS.serverUrl)
      set((s) => ({
        ...at(s, defaultServerUrl),
        choice: 'cloud',
        lastOwnUrl: ownServerUrl(s) || s.lastOwnUrl,
      }))
    },

    chooseSelfHosted: () => set({ choice: 'self' }),
  }))
}
