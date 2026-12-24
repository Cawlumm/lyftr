import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import type { LyftrClient } from '../client'
import { todayStr } from '../utils/dateUtils'
import { i18n } from '../i18n'
import { isRecord } from './workoutSession'

// Every exercise's best sets really lifted (GET /stats/bests), kept on the phone so a screen draws
// them at once and with no signal. Owner, sign-out and server rules are lastSets'. Nothing here
// ever raises an error: a read that fails, or a server without the route, leaves what was held.
export const BESTS_KEY = 'lyftr_bests'

const READ_AGAIN_MS = 10 * 60_000
const RETRY_MS = 60_000

export interface BestsStore {
  /** Null until this account's answer is held. */
  bests: types.ExerciseBests[] | null
  /** Reads when a read is owed. Safe to call at any time, and nothing needs to wait for it. */
  sync: () => Promise<void>
  /** The account's workouts changed here: what is held is shown until the new answer lands. */
  changed: () => void
  /** Another account or server, or none: nothing held carries over. */
  follow: () => void
  /** Sign-out: the kept copy goes with the account. */
  forget: () => void
}

const readable = (v: unknown): v is types.ExerciseBests =>
  isRecord(v) && typeof v.exercise_id === 'number' && typeof v.equipment === 'string' && typeof v.sets_52 === 'number'

export function createBestsStore(client: LyftrClient, storage: StorageAdapter, ownerOf: () => types.SessionOwner | null) {
  let account = 0
  // Counts local changes: a read that left before one is stale when it lands.
  let version = 0
  let readAt = 0
  let triedAt = 0
  // The day the held answer was asked for: its windows move with the date.
  let day = ''
  // The language it was asked in: the names come translated.
  let language: string | undefined
  let restoring: Promise<void> | null = null
  let reading: Promise<void> | null = null
  let writing: Promise<unknown> = Promise.resolve()
  const write = (op: () => Promise<void>) => {
    writing = writing.then(op).catch(() => {})
  }

  return create<BestsStore>((set, get) => {
    const restore = (owner: types.SessionOwner) =>
      (restoring ??= (async () => {
        const mine = account
        try {
          await writing
          const kept: unknown = JSON.parse((await storage.get(BESTS_KEY)) ?? 'null')
          if (mine !== account || get().bests || !isRecord(kept) || !isRecord(kept.owner) || !Array.isArray(kept.exercises)) return
          if (kept.owner.user_id !== owner.user_id || kept.owner.server_url !== owner.server_url) return
          set({ bests: kept.exercises.filter(readable) })
        } catch {
          // An unreadable copy is no copy.
        }
      })())

    const read = (): Promise<void> => {
      if (reading) return reading
      const mine = account
      const from = version
      const asked = todayStr()
      triedAt = Date.now()
      language = i18n.resolvedLanguage
      const run: Promise<void> = (async () => {
        try {
          const answer = await client.statsAPI.bests(asked)
          const owner = ownerOf()
          if (mine !== account || from !== version || !Array.isArray(answer?.exercises)) return
          // A tab left open while another signed in: an answer that is not this owner's is nobody's.
          if (!owner || answer.user_id !== owner.user_id) return
          readAt = Date.now()
          day = asked
          const exercises = answer.exercises.filter(readable)
          set({ bests: exercises })
          const value = JSON.stringify({ owner, exercises })
          write(() => storage.set(BESTS_KEY, value))
        } catch {
          // Held values stand.
        }
      })().finally(() => {
        if (reading !== run) return
        reading = null
        if (mine === account && from !== version) void read()
      })
      reading = run
      return run
    }

    const drop = () => {
      account++
      readAt = 0
      triedAt = 0
      day = ''
      restoring = null
      reading = null
      set({ bests: null })
    }

    return {
      bests: null,

      sync: async () => {
        const owner = ownerOf()
        if (!owner) return
        await restore(owner)
        const now = Date.now()
        const fresh = (now - readAt < READ_AGAIN_MS && day === todayStr()) || now - triedAt < RETRY_MS
        if (fresh && language === i18n.resolvedLanguage) return
        await read()
      },

      changed: () => {
        version++
        readAt = 0
        triedAt = 0
        if (ownerOf()) void get().sync()
      },

      follow: () => {
        drop()
        void get().sync()
      },

      forget: () => {
        drop()
        write(() => storage.remove(BESTS_KEY))
      },
    }
  })
}
