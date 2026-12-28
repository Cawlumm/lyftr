import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter, STORAGE_KEYS, readTwice } from '../storage'
import type { LyftrClient, UiMessage } from '../client'
import type { Phone } from '../backend'
import type { ServerStore } from './server'

export interface AuthStore {
  user: types.User | null
  isAuthenticated: boolean
  isHydrated: boolean            // true once initial storage read completes
  isLoading: boolean
  /** The account was made in this run of the app, so onboarding is still to come. In memory only. */
  justRegistered: boolean
  /** Who the signed-in person is with. Null: signed out. */
  place: 'phone' | 'server' | null
  /** Signed out with a person's data on the phone that is not in use. */
  phoneData: boolean
  /** The phone's data could not be opened. */
  phoneFailed: boolean
  /** Storage would not say whether anyone is signed in. Nothing kept is touched on the strength of it. */
  sessionUnread: boolean
  // The inputs of the message, not its text: the screen runs it through uiMessage() at render, so
  // a failure already on screen follows a language switch.
  error: UiMessage | null
  hydrate:   () => Promise<void>
  login:     (email: string, password: string) => Promise<void>
  register:  (email: string, password: string, extra?: RegisterExtra) => Promise<void>
  logout:    () => Promise<void>
  /** Starts, or takes up again, the person on the phone. No account and no server. */
  enterPhone: () => Promise<void>
  changeEmail: (email: string, currentPassword: string) => Promise<types.User>
  clearError: () => void
}

// Every request settles: the phone's data gets this long to answer before it counts as failed.
export const PHONE_WAIT_MS = 10_000
const inTime = <T>(answer: Promise<T>): Promise<T> => new Promise((resolve, reject) => {
  const late = setTimeout(() => reject(new Error('the phone did not answer')), PHONE_WAIT_MS)
  answer.then(resolve, reject).finally(() => clearTimeout(late))
})

/** What a server may ask for at sign-up beyond email and password; each is sent only when set. */
export interface RegisterExtra {
  inviteCode?: string
  consent?: boolean
}

/** The phone's own data and the server store that names it. */
export interface OnPhone {
  phone: Phone
  server: () => Pick<ServerStore, 'enterPhone' | 'leavePhone' | 'hasAddress' | 'demo'>
  /** Asked where using the phone takes an account: whether the data here has its person signed in
   *  (an ended session counts), and whether it is nobody's yet. Without it, anyone may enter. */
  holder?: () => Promise<{ signedIn: boolean; unclaimed: boolean }>
}

// Factory — bind the store to a platform client + storage adapter. Unlike the web
// store (synchronous localStorage read at module init), initial auth state is loaded
// asynchronously via `hydrate()`, called once at app startup.
// `serverAddress` reads the server a sign-in goes to: the answer of one that was asked elsewhere is
// dropped, so its token never reaches the address chosen since.
export function createAuthStore(client: LyftrClient, storage: StorageAdapter, onPhone: OnPhone | null = null, serverAddress: () => string = () => '') {
  const clearSession = () => Promise.all([
    storage.remove(STORAGE_KEYS.access),
    storage.remove(STORAGE_KEYS.refresh),
    storage.remove(STORAGE_KEYS.user),
  ])

  // Out of the phone, with its data kept. Call once the data has been rested.
  const signedOutOfPhone = (server: OnPhone['server']) => {
    useStore.setState({ user: null, isAuthenticated: false, justRegistered: false, error: null, place: null, phoneData: true })
    // After the sign-out, so the server's address never stands beside the phone's person.
    server().leavePhone()
  }

  const look = async ({ phone, holder }: OnPhone) => {
    const found = await phone.find()
    return { found, ...(found && holder ? await holder() : { signedIn: true, unclaimed: true }) }
  }

  // A start with a session never looks at the phone, so leaving the session does: Welcome offers
  // the data that is there. Not waited for, and a phone that cannot answer offers nothing.
  const lookForPhoneData = () => {
    if (!onPhone) return
    void inTime(look(onPhone)).then(({ found, unclaimed }) => {
      if (useStore.getState().place === null) useStore.setState({ phoneData: !!found && unclaimed })
    }).catch(() => {})
  }

  // A server's account is never the phone's person: if the phone was entered while the answer was
  // on its way, it is left first. From the last check to the end nothing waits, so nothing gets in.
  const signIn = async (data: types.AuthResponse, justRegistered: boolean, sentTo: string) => {
    const moved = () => serverAddress() !== sentTo
    const wrote = !moved()
    if (wrote) {
      await storage.set(STORAGE_KEYS.access, data.token)
      await storage.set(STORAGE_KEYS.refresh, data.refresh_token)
      await storage.set(STORAGE_KEYS.user, JSON.stringify(data.user))
    }
    if (moved()) {
      // Only what this call wrote: a sign-in made since keeps its session.
      if (wrote && (await storage.get(STORAGE_KEYS.access)) === data.token) await clearSession()
      useStore.setState({ isLoading: false })
      return
    }
    if (onPhone && useStore.getState().place === 'phone') {
      try {
        await inTime(onPhone.phone.rest())
      } catch (err) {
        await clearSession()
        throw err
      }
      signedOutOfPhone(onPhone.server)
    }
    useStore.setState({ user: data.user, isAuthenticated: true, isLoading: false, justRegistered, place: 'server', sessionUnread: false })
  }

  const useStore = create<AuthStore>((set, get) => ({
    user: null,
    isAuthenticated: false,
    isHydrated: false,
    isLoading: false,
    justRegistered: false,
    place: null,
    phoneData: false,
    phoneFailed: false,
    sessionUnread: false,
    error: null,

    // Who answers is decided here (the start table in docs/guides/phone.md). Without a phone
    // there is only the stored session.
    // It always settles: a rejected read would leave the app on its opening picture.
    hydrate: async () => {
      const read = async () => {
        const [token, userStr] = await Promise.all([
          storage.get(STORAGE_KEYS.access),
          storage.get(STORAGE_KEYS.user),
        ])
        const user = token && userStr ? (JSON.parse(userStr) as types.User) : null
        return { user, reachable: !user || !onPhone || (await onPhone.server().hasAddress()) }
      }
      // This also runs again while the app is open: a sign-in made during the read is not undone by it.
      const before = get().isAuthenticated
      const overtaken = () => !before && get().isAuthenticated
      // Null is "cannot say", which is not "no session": nothing is cleared, and the next start reads again.
      const stored = await readTwice(read).catch(() => null)
      if (overtaken()) return
      const sessionUnread = !stored
      let user = stored?.user ?? null
      // A session with no address can reach nobody: an iPhone's key store outlives the app.
      if (stored && !stored.reachable) {
        await clearSession().catch(() => {})
        user = null
      }
      const session = !!user
      if (!session && onPhone) {
        try {
          const { found, signedIn, unclaimed } = await inTime(look(onPhone))
          if (overtaken()) return
          if (found?.inUse && signedIn) {
            // Before anyone is signed in, so the phone's person is never paired with a server.
            onPhone.server().enterPhone()
            set({ user: found.user, isAuthenticated: true, isHydrated: true, place: 'phone', phoneData: false, phoneFailed: false, sessionUnread: false })
          } else {
            set({ user: null, isAuthenticated: false, isHydrated: true, place: null, phoneData: !!found && unclaimed, phoneFailed: false, sessionUnread })
          }
        } catch {
          // The app must still start.
          set({ user: null, isAuthenticated: false, isHydrated: true, place: null, phoneFailed: true, sessionUnread })
        }
        return
      }
      set({ user, isAuthenticated: session, isHydrated: true, place: session ? 'server' : null, sessionUnread })
      // The cached user predates fields the server has since added (is_admin), so a device
      // signed in before an upgrade would keep showing the old shape until the next login.
      // Not awaited and never fatal: offline, the cached copy is what there is.
      if (session) {
        try {
          void Promise.resolve(client.userAPI.me()).then(async (fresh) => {
            // The answer may come back after a sign-out, with the phone's person in this one's place.
            if (!fresh || !useStore.getState().isAuthenticated || useStore.getState().place === 'phone') return
            await storage.set(STORAGE_KEYS.user, JSON.stringify(fresh))
            useStore.setState({ user: fresh })
          }).catch(() => {})
        } catch {
          // best-effort
        }
      }
    },

    login: async (email, password) => {
      set({ isLoading: true, error: null })
      try {
        const sentTo = serverAddress()
        await signIn(await client.authAPI.login({ email, password }), false, sentTo)
      } catch (err: any) {
        // Same message logic as the web login page: server-provided error if present,
        // else a status-aware hint (network/CORS, 5xx, misconfigured URL) via apiErrorMessage.
        set({ error: { key: 'auth.login.failed', cause: err, detail: 'full' }, isLoading: false })
        throw err
      }
    },

    register: async (email, password, extra) => {
      set({ isLoading: true, error: null })
      try {
        const sentTo = serverAddress()
        const data = await client.authAPI.register({
          email,
          password,
          ...(extra?.inviteCode ? { invite_code: extra.inviteCode } : {}),
          ...(extra?.consent ? { consent: true } : {}),
        })
        await signIn(data, true, sentTo)
      } catch (err: any) {
        set({ error: { key: 'auth.register.failed', cause: err, detail: 'full' }, isLoading: false })
        throw err
      }
    },

    logout: async () => {
      // Leaving the phone keeps its data and tells no server anything.
      if (onPhone && get().place === 'phone') {
        await inTime(onPhone.phone.rest())
        signedOutOfPhone(onPhone.server)
        return
      }
      // Read before the storage is cleared, sent after, and never awaited: signing out has to
      // work with no network, and what the server learns is a courtesy (it stops a copied
      // refresh token living out its 30 days), not a precondition. Any failure, including a
      // client without the method, is swallowed for the same reason.
      const refreshToken = await storage.get(STORAGE_KEYS.refresh)
      await clearSession()
      set({ user: null, isAuthenticated: false, justRegistered: false, error: null, place: null })
      lookForPhoneData()
      if (refreshToken) {
        try {
          void Promise.resolve(client.authAPI.logout(refreshToken)).catch(() => {})
        } catch {
          // best-effort
        }
      }
    },

    enterPhone: async () => {
      if (!onPhone || get().isAuthenticated) return
      // The token on its way is the demo's: entering the phone would move the address back under it.
      const demoSigningIn = () => onPhone.server().demo && get().isLoading
      if (demoSigningIn()) return
      if (onPhone.holder && !(await inTime(look(onPhone))).signedIn) return
      const user = await inTime(onPhone.phone.start()).catch((err) => {
        // Waited for too long, the start still lands: the rest asked for now comes after it, so that
        // the next launch does not open the phone's person over whatever was chosen since.
        void onPhone.phone.rest().catch(() => {})
        throw err
      })
      // A sign-in that landed meanwhile keeps the app, and so does a demo one still on its way:
      // the phone's data goes back to rest.
      if (get().place === 'server' || demoSigningIn()) {
        await inTime(onPhone.phone.rest())
        set({ phoneData: true })
        return
      }
      onPhone.server().enterPhone()
      set({ user, isAuthenticated: true, justRegistered: false, error: null, place: 'phone', phoneData: false, phoneFailed: false, sessionUnread: false })
    },

    // No try/catch and no store.error: the screen's useAsyncAction reports the failure
    // where the tap was, and a failed call leaves state and storage untouched. This is
    // the only place the outgoing address is trimmed.
    changeEmail: async (email, currentPassword) => {
      const user = await client.userAPI.changeEmail({ email: email.trim(), current_password: currentPassword })
      await storage.set(STORAGE_KEYS.user, JSON.stringify(user))
      set({ user })
      return user
    },

    clearError: () => set({ error: null }),
  }))
  return useStore
}
