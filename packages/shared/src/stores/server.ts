import { create } from 'zustand'
import { StorageAdapter, STORAGE_KEYS, readTwice } from '../storage'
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
  /** On the public demo: `serverUrl` is the demo's, and `homeUrl` is what leaving goes back to. */
  demo: boolean
  /** The server's address from before the phone or the demo; '' while on neither. */
  homeUrl: string
  enterPhone: () => void
  leavePhone: () => void
  enterDemo: () => Promise<void>
  leaveDemo: () => Promise<void>
  /** Whether the client has somewhere to send a request. */
  hasAddress: () => Promise<boolean>
  hydrate: () => Promise<void>
  setServerUrl: (url: string) => Promise<void>
  chooseCloud: () => Promise<void>
  chooseSelfHosted: () => void
}

type ServerState = Pick<ServerStore, 'serverUrl' | 'defaultServerUrl' | 'cloudOffered' | 'choice'>
  & Partial<Pick<ServerStore, 'phone' | 'demo' | 'homeUrl'>>

// The phone and the demo are no address of the user's: while on either, these two read the
// server to go back to.
const atHome = (s: ServerState): string => (s.phone || s.demo ? s.homeUrl ?? '' : s.serverUrl)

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

  // The server's address. On the phone or the demo it waits in `homeUrl`, and `serverUrl` stays put.
  const at = (s: Pick<ServerStore, 'phone' | 'demo'>, url: string) => (s.phone || s.demo ? { homeUrl: url } : { serverUrl: url })

  // Entering the demo waits on storage. Whatever is chosen during that wait comes after it and wins.
  let demoWanted = false

  return create<ServerStore>((set, get) => ({
    serverUrl: defaultServerUrl,
    isHydrated: false,
    defaultServerUrl,
    cloudOffered,
    choice: initialChoice,
    lastOwnUrl: '',
    phone: false,
    demo: false,
    homeUrl: '',

    // The phone and the demo never hold at once, and `homeUrl` stays the address from before both.
    enterPhone: () => {
      demoWanted = false
      // The next start must not find the demo's mark: it may not even be read yet.
      if (demoUrl) void storage.remove(STORAGE_KEYS.demo)
      set((s) => (s.phone ? s : { phone: true, demo: false, homeUrl: s.demo ? s.homeUrl : s.serverUrl, serverUrl: PHONE_OWNER.server_url }))
    },

    leavePhone: () => set((s) => (s.phone ? { phone: false, serverUrl: s.homeUrl, homeUrl: '' } : s)),

    enterDemo: async () => {
      if (!demoUrl || get().demo) return
      demoWanted = true
      await storage.set(STORAGE_KEYS.demo, '1')
      if (!demoWanted) {
        await storage.remove(STORAGE_KEYS.demo)
        return
      }
      // Already there when called twice: `homeUrl` must not become the demo's address.
      set((s) => (s.demo ? s : { demo: true, phone: false, homeUrl: s.phone ? s.homeUrl : s.serverUrl, serverUrl: demoUrl }))
    },

    leaveDemo: async () => {
      demoWanted = false
      if (!get().demo) return
      await storage.remove(STORAGE_KEYS.demo)
      // Someone else may have left during the wait, and `homeUrl` is empty by then.
      set((s) => (s.demo ? { demo: false, serverUrl: s.homeUrl, homeUrl: '' } : s))
    },

    // As the client resolves it (client.ts).
    hasAddress: async () => {
      if (demoUrl && (await storage.get(STORAGE_KEYS.demo))) return true
      const raw = await storage.get(STORAGE_KEYS.serverUrl)
      return !!((raw ? normalizeServerUrl(raw) : '') || defaultServerUrl)
    },

    hydrate: async () => {
      // The app waits for this. Unread is the default here and nothing is written: each request
      // reads the stored address for itself.
      const readOrNull = (key: string) => readTwice(() => storage.get(key)).catch(() => null)
      const raw = await readOrNull(STORAGE_KEYS.serverUrl)
      // With a cloud offered, read the value the way the client will (it normalizes, and falls
      // back to the default), so the sheet can never show one server while requests go to another.
      const stored = cloudOffered && raw ? normalizeServerUrl(raw) : raw
      const own = stored && stored !== defaultServerUrl ? stored : ''
      const home = own || defaultServerUrl
      const demo = !!demoUrl && !!(await readOrNull(STORAGE_KEYS.demo))
      const choice = own ? 'self' : initialChoice
      // The sign-in store may have handed over to the phone before these reads came back.
      set((s) => (s.phone
        ? { homeUrl: home, choice, isHydrated: true }
        : { serverUrl: demo ? demoUrl : home, homeUrl: demo ? home : '', demo, choice, isHydrated: true }))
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
        set((s) => ({ ...at(s, normalized), choice: 'self', lastOwnUrl: normalized }))
      } else {
        await storage.remove(STORAGE_KEYS.serverUrl)
        set((s) => at(s, defaultServerUrl))
      }
    },

    chooseCloud: async () => {
      if (!cloudOffered) return
      await get().leaveDemo()
      await storage.remove(STORAGE_KEYS.serverUrl)
      set((s) => ({
        ...at(s, defaultServerUrl),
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
