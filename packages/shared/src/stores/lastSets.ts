import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import type { LyftrClient } from '../client'
import { lastTimesOfPayload, mergeLastTimes, type LastTimes } from '../utils/lastSets'
import { isRecord } from './workoutSession'

// "Last time" for every exercise the account has logged, kept on the phone so it is there with no
// signal. Nothing here ever raises an error: a read that fails leaves what was held.
export const LAST_SETS_KEY = 'lyftr_last_sets'

// How long a read stands before another device's workouts are asked for again, and how long a
// failed one waits. The second also keeps an error answer from asking again at once: any answer
// from the server calls sync().
const READ_AGAIN_MS = 10 * 60_000
const RETRY_MS = 60_000

export interface LastSetsStore {
  last: LastTimes
  /** Reads when a read is owed. Safe to call at any time. */
  sync: () => Promise<void>
  /** The account's workouts changed here: what is held is out of date. */
  changed: () => void
  /** A workout this phone just sent: the next one sees it even if no read gets through. */
  learn: (payload: Record<string, any>) => void
  /** Another account or server, or none: nothing held carries over. */
  follow: () => void
  /** Sign-out: the kept copy goes with the account. */
  forget: () => void
}

const same = (a: unknown, b: types.SessionOwner) =>
  isRecord(a) && a.user_id === b.user_id && a.server_url === b.server_url

const readable = (v: unknown): v is types.LastTime =>
  isRecord(v) && typeof v.exercise_id === 'number' && typeof v.started_at === 'string' &&
  Array.isArray(v.sets) && v.sets.every(isRecord)

export function createLastSetsStore(client: LyftrClient, storage: StorageAdapter, ownerOf: () => types.SessionOwner | null) {
  let account = 0
  // Counts local changes: a read that left before one is stale when it lands.
  let version = 0
  let readAt = 0
  let triedAt = 0
  let restoring: Promise<void> | null = null
  let reading: Promise<void> | null = null
  let writing: Promise<unknown> = Promise.resolve()
  const write = (op: () => Promise<void>) => {
    writing = writing.then(op).catch(() => {})
  }

  return create<LastSetsStore>((set, get) => {
    const keep = () => {
      const owner = ownerOf()
      if (!owner) return
      const value = JSON.stringify({ owner, exercises: Object.values(get().last) })
      write(() => storage.set(LAST_SETS_KEY, value))
    }

    const restore = (owner: types.SessionOwner) =>
      (restoring ??= (async () => {
        const mine = account
        try {
          await writing
          const kept: unknown = JSON.parse((await storage.get(LAST_SETS_KEY)) ?? 'null')
          if (mine !== account || !isRecord(kept) || !same(kept.owner, owner) || !Array.isArray(kept.exercises)) return
          // Under what was learned meanwhile, which is newer.
          set({ last: mergeLastTimes(mergeLastTimes({}, kept.exercises.filter(readable)), Object.values(get().last)) })
        } catch {
          // An unreadable copy is no copy.
        }
      })())

    const read = (): Promise<void> => {
      if (reading) return reading
      const mine = account
      const from = version
      triedAt = Date.now()
      const run: Promise<void> = (async () => {
        try {
          const list = await client.exerciseAPI.lastSets()
          if (mine !== account || from !== version || !Array.isArray(list)) return
          readAt = Date.now()
          // The whole answer replaces what was held, so a deleted workout drops out.
          set({ last: mergeLastTimes({}, list.filter(readable)) })
          keep()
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
      restoring = null
      reading = null
      set({ last: {} })
    }

    return {
      last: {},

      sync: async () => {
        const owner = ownerOf()
        if (!owner) return
        await restore(owner)
        const now = Date.now()
        if (now - readAt < READ_AGAIN_MS || now - triedAt < RETRY_MS) return
        await read()
      },

      changed: () => {
        version++
        readAt = 0
        triedAt = 0
        void get().sync()
      },

      learn: (payload) => {
        const owner = ownerOf()
        if (!owner) return
        const mine = account
        void restore(owner).then(() => {
          if (mine !== account) return
          set({ last: mergeLastTimes(get().last, lastTimesOfPayload(payload)) })
          keep()
        })
      },

      follow: () => {
        drop()
        void get().sync()
      },

      forget: () => {
        drop()
        write(() => storage.remove(LAST_SETS_KEY))
      },
    }
  })
}
