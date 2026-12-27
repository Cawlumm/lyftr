// The account the phone's data is kept in step with, and when a visit is made (docs/guides/sync.md).
// It never decides who answers a screen: that stays the phone (docs/guides/phone.md).
import './marker'
import { create } from 'zustand'
import type { AccountDeps, AccountStart, Phone, PhoneAccount, PhoneAccountState, SyncAnswer } from '../backend'
import { createClient } from '../client'
import { STORAGE_KEYS, type StorageAdapter } from '../storage'
import type { AuthResponse } from '../types'
import { outboxBackoffMs } from '../stores/workoutOutbox'
import { OtherAccountError } from './sync'

/** The account's own keys, so that its session is never a server person's. */
export const accountKey = (key: string) => `phone_${key}`
const NOTE = accountKey('account')

/** A whole history over a slow line; a cold server too. */
const VISIT_TIMEOUT_MS = 60_000
/** From the last edit to the visit: several edits in a row are one. */
const AFTER_EDIT_MS = 5_000
/** An app opened again this soon with nothing to send has nothing to ask. */
const FRESH_MS = 30_000

interface Note { id: number; email: string }

export function createPhoneAccount(phone: Pick<Phone, 'sync' | 'start' | 'find'>, { storage, url, inUse, isForeground, onReceived }: AccountDeps): PhoneAccount {
  const own: StorageAdapter = {
    get: (key) => storage.get(accountKey(key)),
    set: (key, value) => storage.set(accountKey(key), value),
    remove: (key) => storage.remove(accountKey(key)),
  }
  const client = createClient(own, {
    defaultServerUrl: url,
    // The note stays: the screen asks this same person to sign in again.
    onAuthFailure: () => { stop(); useAccount.setState({ session: 'ended' }) },
  })

  const useAccount = create<PhoneAccountState>(() => ({
    session: 'none', email: null, isHydrated: false, at: null, waiting: 0, refused: 0, problem: null,
  }))

  let note: Note | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let triedAt = 0
  let running: Promise<boolean> | null = null
  // Counts the sign-ins and sign-outs, so that a visit begun before one says nothing after it.
  let turn = 0

  const stop = () => { clearTimeout(timer); timer = undefined }
  const later = (ms: number) => { stop(); timer = setTimeout(() => { timer = undefined; void visit() }, ms) }
  const keyOf = ({ id }: Note) => `cloud|${id}`

  const look = async () => {
    const { at, waiting, refused } = await phone.sync.state()
    useAccount.setState({ at, waiting, refused })
  }

  const send = (mine: number) => async (request: object): Promise<SyncAnswer | null> => {
    if (mine !== turn) throw new Error('the account was left')
    const answer = await client.api.post<{ data: SyncAnswer } | ''>('/sync', request, { timeout: VISIT_TIMEOUT_MS })
    if (mine !== turn) throw new Error('the account was left')
    if (answer.status === 204) return null
    const data = answer.data && answer.data.data
    // A gate of a hotel's network answers 200 with a page of its own.
    if (!data || typeof data.epoch !== 'string' || typeof data.seq !== 'number' || !Array.isArray(data.parcels)) throw new Error('not an answer of the server')
    return data
  }

  const visitNow = async (): Promise<boolean> => {
    const mine = turn
    stop()
    triedAt = Date.now()
    try {
      const { trouble } = await phone.sync.run(keyOf(note!), send(mine), onReceived)
      if (mine !== turn) return false
      failures = 0
      useAccount.setState({ problem: trouble })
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
  const visit = (): Promise<boolean> => {
    if (!note || useAccount.getState().session !== 'in' || !(inUse() || joining)) return Promise.resolve(false)
    if (!isForeground() && failures > 0) return Promise.resolve(false)
    running ??= visitNow().finally(() => { running = null })
    return running
  }
  let joining = false

  const leave = async () => {
    turn++
    note = null
    stop()
    failures = 0
    await Promise.all([STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user].map((key) => own.remove(key)))
    await storage.remove(NOTE)
    useAccount.setState({ session: 'none', email: null, problem: null })
  }

  const enter = async (ask: () => Promise<AuthResponse>, { adopt = false }: AccountStart = {}): Promise<boolean> => {
    const data = await ask()
    // The visit of an account left a moment ago must be over before the data is anyone else's.
    turn++
    stop()
    await running?.catch(() => {})
    try {
      const next = { id: data.user.id, email: data.user.email }
      const account = (await phone.find()) && (await phone.sync.state()).account
      if (account && account !== keyOf(next)) {
        if (!adopt) throw new OtherAccountError()
        await phone.sync.forget()
      }
      await phone.start()
      await own.set(STORAGE_KEYS.access, data.token)
      await own.set(STORAGE_KEYS.refresh, data.refresh_token)
      await storage.set(NOTE, JSON.stringify(next))
      note = next
    } catch (error) {
      void client.authAPI.logout(data.refresh_token).catch(() => {})
      throw error
    }
    failures = 0
    useAccount.setState({ session: 'in', email: note.email, problem: null })
    joining = true
    try { return await visit() } finally { joining = false }
  }

  phone.sync.onEdited(() => {
    if (useAccount.getState().session !== 'in') return
    useAccount.setState((s) => ({ waiting: Math.max(1, s.waiting) }))
    // While there is no signal the longer wait stands.
    if (!failures) later(AFTER_EDIT_MS)
  })

  return {
    use: useAccount,

    hydrate: async () => {
      const [kept, token] = await Promise.all([storage.get(NOTE), own.get(STORAGE_KEYS.access)])
      try { note = JSON.parse(kept ?? 'null') } catch { note = null }
      useAccount.setState({ session: note ? (token ? 'in' : 'ended') : 'none', email: note?.email ?? null, isHydrated: true })
      if (note && inUse()) await look().catch(() => {})
    },

    signIn: (email, password, how) => enter(() => client.authAPI.login({ email, password }), how),
    register: (email, password, extra, how) => enter(() => client.authAPI.register({
      email, password,
      ...(extra?.inviteCode ? { invite_code: extra.inviteCode } : {}),
      ...(extra?.consent ? { consent: true } : {}),
    }), how),

    signOut: async () => {
      const refresh = await own.get(STORAGE_KEYS.refresh)
      await leave()
      if (refresh) void client.authAPI.logout(refresh).catch(() => {})
    },

    deleteAccount: async (password) => {
      await client.userAPI.deleteAccount(password)
      await leave()
      await running?.catch(() => {})
      await phone.sync.forget()
    },

    now: () => { failures = 0; return visit() },

    opened: () => {
      const { waiting, problem } = useAccount.getState()
      if (waiting || problem || Date.now() - triedAt > FRESH_MS || Date.now() < triedAt) { failures = 0; void visit() }
    },

    // The app may be stopped at any moment from here, so what was edited goes now.
    closing: () => { if (timer && !failures) void visit() },
  }
}
