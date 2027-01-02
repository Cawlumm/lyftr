// The account the phone's data is kept in step with, and when a visit is made (docs/guides/sync.md).
// It never decides who answers a screen: that stays the phone (docs/guides/phone.md).
import './marker'
import { create } from 'zustand'
import type { AccountDeps, AccountStart, Phone, AccountPerson, PhoneAccount, PhoneAccountState, SyncAnswer } from '../backend'
import { createClient, testServerConnection, type LyftrClient } from '../client'
import { STORAGE_KEYS, type StorageAdapter } from '../storage'
import type { AuthResponse, Grant } from '../types'
import { outboxBackoffMs } from '../stores/workoutOutbox'
import { underWay } from '../utils/underWay'
import { OtherAccountError } from './sync'

/** The account's own keys, so that its session is never a server person's. */
export const accountKey = (key: string) => `phone_${key}`

/** A whole history over a slow line; a cold server too. */
const VISIT_TIMEOUT_MS = 60_000
/** From the last edit to the visit: several edits in a row are one. */
const AFTER_EDIT_MS = 5_000
/** An app opened again this soon with nothing to send has nothing to ask. */
const FRESH_MS = 30_000

/** The server answers and stores nothing: asking again soon changes nothing. */
const refusedAll = (problem: PhoneAccountState['problem']) => problem === 'lapsed' || problem === 'full' || problem === 'clock'

// The server said no to the deletion: nothing was deleted by it. A session it no longer knows says
// nothing about a deletion asked for earlier: that is also what the first request after one hears.
const SESSION_GONE = ['SIGN_IN_REQUIRED', 'SESSION_INVALID', 'SESSION_EXPIRED', 'WRONG_TOKEN_TYPE', 'ACCOUNT_NOT_FOUND']
const refusedDeletion = (error: any, askedBefore: boolean) => {
  const code = error?.response?.data?.code
  if (typeof code !== 'string' || error.response.status >= 500 || code === 'ACCOUNT_NOT_FOUND') return false
  return !askedBefore || !SESSION_GONE.includes(code)
}

const GRANT = 'grant'
/** What the service last said of photos, and how long that is not asked again. */
const PHOTOS = 'photos'
const ASK_PHOTOS_MS = 10 * 60_000
/** A photo over a slow line. */
const PHOTO_TIMEOUT_MS = 60_000

const parsed = (text: string): Grant | null => {
  try {
    return JSON.parse(text) as Grant
  } catch {
    return null
  }
}

export function createPhoneAccount(phone: Pick<Phone, 'sync' | 'start' | 'find' | 'photos'>, { storage, url, inUse, isForeground, onReceived }: AccountDeps): PhoneAccount {
  // Counts the sign-ins and sign-outs, so that a visit begun before one changes nothing after it.
  let turn = 0

  // The session of one turn. A refresh that ends after the turn has nothing to write to.
  const session = () => {
    const mine = turn
    const own: StorageAdapter = {
      get: (key) => (mine === turn ? storage.get(accountKey(key)) : Promise.resolve(null)),
      set: async (key, value) => { if (mine === turn) await storage.set(accountKey(key), value) },
      remove: async (key) => { if (mine === turn) await storage.remove(accountKey(key)) },
    }
    const client = createClient(own, {
      defaultServerUrl: url,
      // Who it was stays: the screen asks this same person to sign in again.
      onAuthFailure: () => { if (mine === turn && note) { stop(); useAccount.setState({ session: 'ended' }) } },
      onSession: (said) => { if (mine === turn && note) void keepGrant(said).catch(() => {}) },
    })
    return { own, client }
  }
  let { own, client } = session()
  // Ends the wait for an answer nobody is here for any more.
  let cut = new AbortController()
  const nextTurn = () => {
    turn++
    cut.abort()
    cut = new AbortController()
    stop()
    stopPhotos()
    ;({ own, client } = session())
  }

  const useAccount = create<PhoneAccountState>(() => ({
    session: 'none', email: null, deleting: false, isHydrated: false, at: null, waiting: 0, refused: 0, photos: 0, photosRefused: 0, photosOn: false, problem: null, grant: null,
  }))

  // The limits are what the last answer says, and none when it says none. A shop_id is the account's for
  // good, so an answer without one does not take it.
  const keepGrant = async ({ free_limits, shop_id = useAccount.getState().grant?.shop_id }: Grant) => {
    const grant: Grant = { ...(free_limits && { free_limits }), ...(shop_id && { shop_id }) }
    useAccount.setState({ grant })
    await own.set(GRANT, JSON.stringify(grant))
  }

  // The server's answer to a provider's proof, which works there once.
  let taken: { id_token: string; answer: AuthResponse } | null = null

  let note: AccountPerson | null = null
  let deletions = 0
  let deletingNow = false
  // Kept with the data, so that an app stopped before the answer still knows what it asked for.
  const markDeleting = async (deleting: boolean) => {
    if (!note || !!note.deleting === deleting) return
    const { id, email } = note
    const next: AccountPerson = { id, email, ...(deleting && { deleting }) }
    await phone.sync.setPerson(next)
    note = next
    useAccount.setState({ deleting })
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let triedAt = 0
  let running: Promise<boolean> | null = null

  const stop = () => { clearTimeout(timer); timer = undefined }
  const later = (ms: number) => { stop(); timer = setTimeout(() => { timer = undefined; void visit() }, ms) }
  const keyOf = ({ id }: AccountPerson) => `cloud|${id}`

  const look = async () => {
    const { at, waiting, refused } = await phone.sync.state()
    const photos = await phone.photos.waiting()
    useAccount.setState({ at, waiting: waiting + photos.waiting, refused: refused + photos.refused, photos: photos.waiting + photos.refused, photosRefused: photos.refused })
  }

  // Ends with the turn, also while the client is getting a new token first, which the signal does not reach.
  const untilLeft = async <T>(ask: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const { signal } = cut
    let left = () => {}
    try {
      return await Promise.race([ask(signal), new Promise<never>((_, reject) => {
        left = () => reject(new Error('the account was left'))
        signal.addEventListener('abort', left)
      })])
    } finally { signal.removeEventListener('abort', left) }
  }

  // With the session of this turn, and nothing of it after the turn.
  const withSession = async <T>(ask: (api: LyftrClient['api'], signal: AbortSignal) => Promise<T>): Promise<T> => {
    const mine = turn
    if (!note || useAccount.getState().session !== 'in') throw new Error('nobody is signed in')
    const answer = await untilLeft((signal) => ask(client.api, signal))
    if (mine !== turn) throw new Error('the account was left')
    return answer
  }
  phone.photos.connect({
    list: () => withSession(async (api, signal) => {
      const { data } = await api.get<{ data: { ids: string[] } }>('/phone-photos', { signal })
      // A gate of a hotel's network answers 200 too.
      if (!Array.isArray(data?.data?.ids)) throw new Error('not an answer of the server')
      return data.data.ids
    }),
    send: (id, part) => withSession(async (api, signal) => {
      const form = new FormData()
      form.append('photo', part as Blob)
      // As exerciseAPI.uploadPhoto.
      const { data } = await api.put<{ data: { id: string } }>(`/phone-photos/${id}`, form, { signal, timeout: PHOTO_TIMEOUT_MS, headers: { 'Content-Type': 'multipart/form-data' } })
      if (data?.data?.id !== id) throw new Error('not an answer of the server')
    }),
    get: (id, size) => withSession(async (api, signal) => {
      const { data, headers } = await api.get<Blob>(`/phone-photos/${id}`, { signal, params: { size }, responseType: 'blob', timeout: PHOTO_TIMEOUT_MS })
      if (!String(headers['content-type']).startsWith('image/')) throw new Error('not a picture')
      return data
    }),
    remove: (id) => withSession((api, signal) => api.delete(`/phone-photos/${id}`, { signal })),
  })

  let photosAsked = 0
  const askPhotos = async () => {
    if (Date.now() - photosAsked < ASK_PHOTOS_MS && Date.now() >= photosAsked) return
    const mine = turn
    const answer = await untilLeft(() => testServerConnection(url))
    if (!answer.ok || mine !== turn) return
    photosAsked = Date.now()
    const on = answer.info.phone_photos === true
    allowPhotos(on)
    await own.set(PHOTOS, on ? '1' : '0')
  }
  const allowPhotos = (on: boolean) => {
    phone.photos.allow(on)
    useAccount.setState({ photosOn: phone.photos.allowed() })
  }

  // The photos have a run, a pause and a count of failures of their own, so that one that cannot go keeps
  // no workout from its account.
  let photoing: Promise<void> | null = null
  let photoFailures = 0
  // A visit ended while they were going: what it was about may not be among them.
  let photosAgain = false
  let photoTimer: ReturnType<typeof setTimeout> | undefined
  const stopPhotos = () => { clearTimeout(photoTimer); photoTimer = undefined }
  const photosLater = (ms: number) => { stopPhotos(); photoTimer = setTimeout(() => { photoTimer = undefined; void sendPhotos() }, ms) }

  // A visit begun after this call, and everything in it taken: what photos may be removed by.
  const fullVisit = async () => {
    while (running) await running
    if (!(await visit()) || useAccount.getState().problem) throw new Error('not everything is in the account')
  }

  const photosNow = async (pressed: boolean) => {
    const mine = turn
    stopPhotos()
    photosAgain = false
    try {
      await askPhotos().catch(() => {})
      await phone.photos.step(fullVisit, pressed)
      photoFailures = 0
      if (photosAgain && mine === turn) photosLater(AFTER_EDIT_MS)
    } catch {
      if (mine === turn && useAccount.getState().session === 'in') photosLater(outboxBackoffMs(photoFailures++))
    } finally {
      if (mine === turn) await look().catch(() => {})
    }
  }

  const sendPhotos = (pressed = false): Promise<void> => {
    if (!note || useAccount.getState().session !== 'in' || !inUse()) return Promise.resolve()
    if (!isForeground() && photoFailures > 0) return Promise.resolve()
    if (photoing) photosAgain = true
    photoing ??= underWay(photosNow(pressed)).finally(() => { photoing = null })
    return photoing
  }

  const send = (mine: number) => async (request: object): Promise<SyncAnswer | null> => {
    if (mine !== turn) throw new Error('the account was left')
    const answer = await untilLeft((signal) => client.api.post<{ data: SyncAnswer } | ''>('/sync', request, { timeout: VISIT_TIMEOUT_MS, signal }))
    if (mine !== turn) throw new Error('the account was left')
    if (answer.status === 204) return null
    const data = answer.data && answer.data.data
    // A gate of a hotel's network answers 200 with a page of its own.
    if (!data || typeof data.epoch !== 'string' || typeof data.seq !== 'number' || !Array.isArray(data.parcels)) throw new Error('not an answer of the server')
    return data
  }

  const visitNow = async (pressed: boolean): Promise<boolean> => {
    const mine = turn
    const asked = deletions
    stop()
    triedAt = Date.now()
    try {
      const { trouble } = await phone.sync.run(keyOf(note!), send(mine), onReceived, pressed)
      if (mine !== turn) return false
      useAccount.setState({ problem: trouble })
      // It answers to this session, so it is there. A deletion asked for meanwhile is another matter.
      if (asked === deletions && !deletingNow) await markDeleting(false).catch(() => {})
      if (trouble) { failures = 0; return true }
      failures = 0
      // Nobody waits at the sign-in for photos, and a pause after a failure stands.
      if (joining) photosLater(AFTER_EDIT_MS)
      else if (pressed || !photoTimer) void sendPhotos(pressed)
      return true
    } catch (error) {
      if (mine !== turn) return false
      if (error instanceof OtherAccountError) useAccount.setState({ problem: 'other' })
      else if (useAccount.getState().session === 'in') {
        useAccount.setState({ problem: (error as any)?.response ? 'server' : 'signal' })
        // Only in front: in the background a timer would run at a moment nobody chose.
        later(outboxBackoffMs(failures++))
      }
      return false
    } finally {
      if (mine === turn) await look().catch(() => {})
    }
  }

  // One at a time. What is edited during a visit is sent by it, or by the one its edit asks for.
  const visit = (pressed = false): Promise<boolean> => {
    if (!note || useAccount.getState().session !== 'in' || !(inUse() || joining)) return Promise.resolve(false)
    if (!isForeground() && failures > 0) return Promise.resolve(false)
    running ??= underWay(visitNow(pressed)).finally(() => { running = null })
    return running
  }
  let joining = false

  // Whoever was signed in is so no longer; the data and its marks stay.
  const leave = async () => {
    const refresh = await own.get(STORAGE_KEYS.refresh)
    const old = client
    nextTurn()
    note = null
    failures = 0
    photoFailures = 0
    photosAsked = 0
    allowPhotos(false)
    useAccount.setState({ session: 'none', email: null, deleting: false, problem: null, grant: null })
    await Promise.all([STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user, GRANT, PHOTOS].map((key) => own.remove(key)))
    if (refresh) void old.authAPI.logout(refresh).catch(() => {})
    // Nobody here to note it with: there is nothing to forget either.
    await phone.sync.setPerson(null).catch(() => {})
  }

  const enter = async (ask: () => Promise<AuthResponse>, { adopt = false }: AccountStart = {}): Promise<boolean> => {
    const data = await ask()
    const next = { id: data.user.id, email: data.user.email }
    const account = (await phone.find()) && (await phone.sync.state()).account
    const others = !!account && account !== keyOf(next)
    if (others && !adopt) {
      if (taken?.answer !== data) void client.authAPI.logout(data.refresh_token).catch(() => {})
      throw new OtherAccountError()
    }
    await leave()
    // The visit of an account left just now must be over before the data is anyone else's.
    await running?.catch(() => {})
    await photoing
    if (others) await phone.sync.forget()
    await phone.start()
    await phone.sync.setPerson(next)
    await own.set(STORAGE_KEYS.access, data.token)
    await own.set(STORAGE_KEYS.refresh, data.refresh_token)
    note = next
    await keepGrant(data)
    useAccount.setState({ session: 'in', email: note.email })
    void askPhotos().catch(() => {})
    return join()
  }

  // Before the person is in the app, which a visit otherwise waits for.
  const join = async () => {
    joining = true
    try { return await visit() } finally { joining = false }
  }

  const signOut = () => {
    // Of somebody who is not in yet it is still needed: another's data is erased, and with that signed
    // out of, before they are let in.
    if (note && taken?.answer.user.id === note.id) taken = null
    return leave()
  }

  phone.sync.onEdited(() => {
    if (!note) return
    useAccount.setState((s) => ({ waiting: Math.max(1, s.waiting) }))
    const { session: is, problem } = useAccount.getState()
    // While there is no signal the longer wait stands, and a server that stores nothing is not asked.
    if (is === 'in' && !failures && !refusedAll(problem)) later(AFTER_EDIT_MS)
  })

  return {
    use: useAccount,

    hydrate: async () => {
      const mine = turn
      // What cannot be read stays unread (isHydrated false), and is asked again when the app comes to
      // the front: it is not "nobody", and a locked iPhone's key store refuses.
      try {
        const person = await phone.sync.person()
        if (mine !== turn) return
        // From here an edit counts as waiting, whether or not the session can be read.
        note = person
        if (note) await look()
        const token = await own.get(STORAGE_KEYS.access)
        const grant = note ? await own.get(GRANT) : null
        const photosOn = await own.get(PHOTOS)
        if (mine !== turn) return
        if (!photosAsked) allowPhotos(photosOn === '1')
        // Whether a photo waits or is here alone depends on it.
        if (note) await look()
        if (grant) useAccount.setState({ grant: parsed(grant) })
        useAccount.setState({ session: note ? (token ? 'in' : 'ended') : 'none', email: note?.email ?? null, deleting: !!note?.deleting, isHydrated: true })
      } catch {}
    },

    signIn: (email, password, how) => enter(() => client.authAPI.login({ email, password }), how),
    register: (email, password, extra, how) => enter(async () => {
      // Asked first: a new account is never the one the data belongs to, and once made it would stay.
      if (!how?.adopt && (await phone.find()) && (await phone.sync.state()).account) throw new OtherAccountError()
      return client.authAPI.register({
        email, password,
        ...(extra?.inviteCode ? { invite_code: extra.inviteCode } : {}),
        ...(extra?.consent ? { consent: true } : {}),
      })
    }, how),

    social: (request, how) => {
      const again = taken?.id_token === request.id_token ? taken.answer : null
      if (again && note?.id === again.user.id) {
        // Signed in by it already, and only the data is still to come.
        if (useAccount.getState().session === 'in') return join()
        taken = null
      }
      return enter(async () => {
        if (taken?.id_token !== request.id_token) taken = { id_token: request.id_token, answer: await client.authAPI.social(request) }
        return taken.answer
      }, how)
    },

    signInMethods: () => client.userAPI.signInMethods(),
    askGrant: async () => {
      if (!note || useAccount.getState().session !== 'in') return
      const mine = turn
      try {
        const said = await client.userAPI.grant()
        // A gate of a hotel's network answers 200 too.
        if (mine === turn && note && typeof said?.shop_id === 'string') await keepGrant(said)
      } catch {}
    },
    setPassword: (next, proof) => client.userAPI.changePassword({ ...proof, new_password: next }),
    changeEmail: async (email, current_password) => {
      const mine = turn
      const user = await client.userAPI.changeEmail({ email, current_password })
      if (mine === turn && note) {
        note = { ...note, email: user.email }
        await phone.sync.setPerson(note)
        useAccount.setState({ email: user.email })
      }
      return user
    },

    signOut,

    deleteAccount: async (proof) => {
      const mine = turn
      deletions++
      deletingNow = true
      const askedBefore = !!note?.deleting
      let answer
      try {
        await markDeleting(true)
        answer = await client.userAPI.deleteAccount(proof)
      } catch (error) {
        if (mine === turn && refusedDeletion(error, askedBefore)) await markDeleting(false).catch(() => {})
        throw error
      } finally {
        deletingNow = false
      }
      // A gate of a hotel's network answers 200 too.
      if (answer?.deleted !== true) throw new Error('not an answer of the server')
      // The data goes on belonging to the account that is gone, so no other one can ever take it.
      await signOut()
      return answer.apple_revoked !== false
    },

    now: async () => {
      failures = 0
      photoFailures = 0
      const answered = await visit(true)
      await photoing
      return answered
    },

    opened: () => {
      const { waiting, problem } = useAccount.getState()
      const urgent = !refusedAll(problem) && (waiting > 0 || problem !== null)
      if (urgent || Date.now() - triedAt > FRESH_MS || Date.now() < triedAt) { failures = 0; photoFailures = 0; stopPhotos(); void visit() }
    },

    // The app may be stopped at any moment from here, so what was edited goes now.
    closing: () => { if (timer && !failures) void visit() },
  }
}
