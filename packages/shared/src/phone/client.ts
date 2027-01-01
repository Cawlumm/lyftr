import './marker'
import { phoneError, type Backend, type Phone } from '../backend'
import type { ServerInfo } from '../client'
import { createPhoneAccount } from './account'
import { fromFile, toFile, type BackupContents } from './backupFile'
import { allHere, covers, deletedHere, loadBackup } from './backupLoad'
import { i18n } from '../i18n'
import type { CatalogExercise, PhoneContext } from './context'
import type { SqlSource } from './driver'
import { PhoneDataError, refusal } from './errors'
import { exerciseApi } from './exercises'
import { historyApi } from './history'
import { foodApi } from './food'
import type { FetchLike } from './foodFetch'
import { programApi } from './programs'
import { goneProgramRows } from './retired'
import { userApi, userOf } from './settings'
import { weightApi } from './weight'
import { workoutCache } from './workoutCache'
import { weeksApi } from './weeks'
import { keptApi } from './kept'
import { workoutApi } from './workouts'
import { Store, type Reader, type StoreOptions, type Writer } from './store'
import { phoneSync } from './sync'
import { photoBox, type PhotoFiles } from './photos'

// The phone as the app is given it (backend.ts): the person, and an answer for every call of the
// client. Each area answers in a file of its own; what none answers yet, or ever, is in NOT_ANSWERED.

/** Why a call has no answer on the phone: `later` (hidden until then), or `never` (the phone has no
 *  use for it). */
type When = 'later' | 'never'

// The reminder to save a file: after this many workouts that no file holds, and not within this long
// of a file or of "Not now".
const ENOUGH_WORKOUTS = 3
const QUIET_MS = 30 * 24 * 60 * 60 * 1000

export const NOT_ANSWERED = {
  userAPI: { deleteAccount: 'never', changeEmail: 'never', changePassword: 'never', signInMethods: 'never', grant: 'never' },
  exerciseAPI: {
    usage: 'later', merge: 'later',
    getPRs: 'never', getHistory: 'never', cacheStatus: 'never', refreshCache: 'never',
  },
  statsAPI: { year: 'later', progress: 'never' },
  importAPI: { preview: 'later', run: 'later' },
} as const satisfies Record<string, Record<string, When>>

// The server's code for "it did not work", under a status that says the phone has no such thing. An
// outbox reads any 5xx as "keep it and try again", so nothing waiting is thrown away.
const notAnswered = async (): Promise<never> => {
  throw phoneError(501, 'INTERNAL_ERROR')
}

const refused = <T extends Record<string, When>>(group: T) =>
  Object.fromEntries(Object.keys(group).map((name) => [name, notAnswered])) as Record<keyof T, typeof notAnswered>

// Every flag named, so that a new one on the server is a type error until the phone has an answer.
const flags: Required<Omit<ServerInfo, 'name' | 'version' | 'terms_url' | 'privacy_url'>> = {
  registration_open: false,
  shop_closed: false,
  demo_mode: false,
  invite_required: false,
  social: [],
  password_reset: false,
  custom_exercises: true,
  // As the hosted service says (photos.allowed).
  custom_exercise_photos: false,
  phone_photos: false,
  custom_exercise_merge: false,
  exercise_history: true,
  year_review: false,
  data_import: false,
  workout_client_id: true,
  log_client_id: true,
  program_edits: true,
  training_progress: true,
  usual_food: true,
  workout_edits: true,
  synced_preferences: true,
  best_sets: true,
  exercise_yours: true,
  workout_summaries: true,
  program_rounds: true,
}

export interface PhoneOptions extends StoreOptions {
  source: SqlSource
  /** The bundled list, read when something first asks about an exercise. */
  catalogue: () => readonly CatalogExercise[]
  /** How long a call waits for its answer. */
  waitMs?: number
  /** The app's version, shown where a server's is. */
  version: string
  /** How the outside food database is reached; the app's own `fetch` unless a test gives one. */
  fetch?: FetchLike
  /** Where the photos of own exercises lie. Without it none can be added. */
  photoFiles?: PhotoFiles
}

/** As long as a server is waited for when the phone is asked at the start (PHONE_WAIT_MS). */
const CALL_WAIT_MS = 10_000

/** A whole history is read or written in one job. */
const FILE_WAIT_MS = 120_000

/** The store with a limit on the caller's wait, so that no screen waits for ever on a database that
 *  does not answer, or on a job that waits for itself. The job stays in line and may still land. */
export const bounded = (store: Store, waitMs: number) => {
  const inTime = <T>(answer: Promise<T>) => new Promise<T>((resolve, reject) => {
    const late = setTimeout(() => reject(phoneError(500, 'INTERNAL_ERROR')), waitMs)
    answer.then(resolve, reject).finally(() => clearTimeout(late))
  })
  return {
    read: <T>(task: (tx: Reader) => Promise<T>) => inTime(store.read(task)),
    write: <T>(task: (tx: Writer) => Promise<T>) => inTime(store.write(task)),
  }
}

export function createPhone({
  source, catalogue, version, photoFiles, waitMs = CALL_WAIT_MS, fetch: ask = (url, init) => fetch(url, init), ...options
}: PhoneOptions): Phone {
  let list: readonly CatalogExercise[] | undefined
  const edited = new Set<() => void>()
  const store = new Store(source, { ...options, onEdited: () => edited.forEach((tell) => tell()) })
  const now = options.now ?? (() => new Date())

  // When the person was made; null when nobody was. Documents with nobody are a damaged database,
  // not an empty one.
  const createdAt = async (tx: Reader) => {
    const created = await tx.meta('created_at')
    if (!created && (await tx.holdsDocuments())) throw new PhoneDataError('unreadable')
    return created
  }

  const present = async (tx: Reader) => {
    if (!(await createdAt(tx))) throw refusal('ACCOUNT_NOT_FOUND')
  }

  const held = bounded(store, waitMs)
  const slow = bounded(store, FILE_WAIT_MS)
  const theList = () => (list ??= catalogue())
  const workouts = workoutCache()

  const context = (hooks: Parameters<Phone['backend']>[0]): PhoneContext => ({
    read: (task) => held.read(async (tx) => { await present(tx); return task(tx) }),
    write: (task) => held.write(async (tx) => { await present(tx); return workouts.watching(tx, task) }),
    get catalogue() { return theList() },
    now,
    locale: () => i18n.resolvedLanguage ?? 'en',
    workouts: workouts.all,
    kept: (docs, make) => workouts.kept(docs, i18n.resolvedLanguage ?? 'en', make),
    // By the lasting id, as the documents name them.
    logged: async (tx) => {
      const last = new Map<string, string>()
      for (const { body } of await workouts.all(tx)) {
        for (const block of body.exercises) {
          if (body.started_at > (last.get(block.exercise) ?? '')) last.set(block.exercise, body.started_at)
        }
      }
      return last
    },
    onHistoryChanged: hooks.onHistoryChanged,
  })

  // Made once: the limits on the outside food database hold for the whole app.
  const food = foodApi(context({ onHistoryChanged: () => {} }), ask, version)

  // Inside a write: the person who is here, or a new one.
  const person = async (tx: Writer) => {
    let created = await createdAt(tx)
    if (created) return created
    // In this job's turn: a read that was in line before an erase may have filled it again.
    workouts.drop()
    const at = now()
    await tx.setMeta('created_at', (created = at.toISOString()))
    // A new person's numbers begin at the clock, so that they are not those of a person removed
    // before: what the app keeps under its own owner is kept by number.
    await tx.setMeta('next_n', String(Math.max(at.getTime(), Number(await tx.meta('next_n')))))
    return created
  }

  const write = () => slow.read(async (tx) => {
    await present(tx)
    return toFile(await tx.every(), {
      exportedAt: now().toISOString(),
      appVersion: version,
      goneLogs: (await tx.metaKeys('gone:log:')).map((key) => key.slice('gone:log:'.length)),
      goneProgramRows: await goneProgramRows(tx),
    }, theList())
  })

  /** Why the database does not open now; null when it does. */
  const trouble = async (keep: (error: unknown) => void = () => {}) => {
    try {
      await store.read(createdAt)
      return null
    } catch (error) {
      keep(error)
      const cause = (error as PhoneDataError).cause
      if (/disk is full|SQLITE_FULL|no space left/i.test(`${error} ${cause}`)) return 'full' as const
      return error instanceof PhoneDataError ? error.reason : 'other' as const
    }
  }

  const backup: Phone['backup'] = {
    write,
    markSaved: (here) => held.write(async (tx) => {
      await present(tx)
      const at = now().toISOString()
      await tx.setMeta('last_backup_at', at)
      // The time again, for a file known to lie where the person put it: a later one is another time.
      if (here) await tx.setMeta('last_backup_here', at)
    }),
    lastSavedHere: () => held.read(async (tx) => {
      const at = await tx.meta('last_backup_here')
      return !!at && at === (await tx.meta('last_backup_at'))
    }),
    lastSaved: () => held.read((tx) => tx.meta('last_backup_at')),
    due: () => held.read(async (tx) => {
      // A stamp later than now is a wrong clock, and keeps nothing quiet.
      const age = (at: string) => now().getTime() - Date.parse(at)
      const past = async (key: string) => {
        const at = await tx.meta(key)
        return at && age(at) >= 0 ? at : null
      }
      const later = await past('backup_later_at')
      const last = await past('last_backup_at')
      if ((later && age(later) < QUIET_MS) || (last && age(last) < QUIET_MS)) return false
      const since = (await workouts.all(tx)).filter((d) => !last || d.edited_at > last)
      return since.length >= ENOUGH_WORKOUTS
    }),
    later: () => held.write(async (tx) => { await present(tx); await tx.setMeta('backup_later_at', now().toISOString()) }),
    read: async (text) => {
      const contents = fromFile(text, theList())
      const counts: Record<string, number> = {}
      // A row the file holds twice is loaded once.
      const seen = new Set<string>()
      for (const { kind, uid } of contents.docs) {
        if (!seen.has(`${kind} ${uid}`)) counts[kind] = (counts[kind] ?? 0) + 1
        seen.add(`${kind} ${uid}`)
      }
      // A database that cannot be opened has nothing to compare with, and the file is still read.
      const gone = await slow.read((tx) => deletedHere(tx, contents)).catch(() => 0)
      const all = await slow.read((tx) => allHere(tx, contents)).catch(() => false)
      return { exportedAt: contents.exportedAt, counts, deletedHere: gone, allHere: all, leftOut: contents.leftOut, contents }
    },
    load: async (preview, opts) => {
      workouts.drop()
      try {
        await slow.write(async (tx) => {
          await person(tx)
          // Asked before the load adds the file's rows.
          const held = await covers(tx, preview.contents as BackupContents)
          await loadBackup(tx, preview.contents as BackupContents, { ...opts, now: now().toISOString() })
          // The person holds this file: where it holds all that was here, it counts as their last one
          // unless they made a later one.
          const made = held && preview.exportedAt && new Date(Math.min(Date.parse(preview.exportedAt), now().getTime())).toISOString()
          const last = await tx.meta('last_backup_at')
          if (made && (!last || made > last)) await tx.setMeta('last_backup_at', made)
        })
      } finally {
        workouts.drop()
      }
    },
    trouble,
    // Only a file nothing can read is moved. One that opens (after a wait that ran out, or a load
    // that failed) stays; a newer app's, or one the disk had no room to upgrade, is refused.
    setAside: async () => {
      let found: unknown
      const why = await trouble((error) => { found = error })
      if (!why) return false
      if (why !== 'unreadable') throw found
      workouts.drop()
      await store.setAside()
      return true
    },
  }

  // Refused with nobody here, as every call: an answer that lands after "delete everything" must not
  // begin a new database.
  const sync = phoneSync({
    read: (task) => slow.read(async (tx) => { await present(tx); return task(tx) }),
    write: async (task) => {
      let touched = false
      try {
        return await slow.write(async (tx) => {
          await present(tx)
          return task({
            ...tx,
            place: (...args) => { touched = true; workouts.drop(); return tx.place(...args) },
            refit: (...args) => { touched = true; workouts.drop(); return tx.refit(...args) },
          })
        })
      } finally {
        // Again, so that nothing read on the way outlives a write that is rolled back.
        if (touched) workouts.drop()
      }
    },
  }, now)

  // Refused with nobody here, as sync.
  const photos = photoBox({
    read: (task) => held.read(async (tx) => { await present(tx); return task(tx) }),
    write: (task) => held.write(async (tx) => { await present(tx); return task(tx) }),
  }, photoFiles ?? null)

  const phone: Phone = {
    photos,
    sync: { ...sync, onEdited: (tell) => { edited.add(tell); return () => { edited.delete(tell) } } },
    account: (deps) => createPhoneAccount(phone, deps),
    weeks: weeksApi(context({ onHistoryChanged: () => {} })),
    get info() { return { name: 'Lyftr', version, ...flags, custom_exercise_photos: photos.allowed() } },
    backup,

    find: () => store.read(async (tx) => {
      const created = await createdAt(tx)
      // "In use" is kept in the database: an iPhone backup brings it back, and leaves AsyncStorage out.
      return created ? { user: userOf(created), inUse: (await tx.meta('in_use')) === '1' } : null
    }),

    // Safe twice, and safe to land after whoever asked stopped waiting: the store does jobs in the
    // order asked, so what was asked for last holds.
    start: () => store.write(async (tx) => {
      const created = await person(tx)
      await tx.setMeta('in_use', '1')
      return userOf(created)
    }),

    rest: () => store.write(async (tx) => {
      if (await tx.meta('created_at')) await tx.setMeta('in_use', '0')
    }),

    // Together, so that the database's turn is the one of this call.
    erase: async () => {
      workouts.drop()
      await Promise.all([photos.clear(), store.erase()])
    },

    backend: (hooks): Backend => {
      const ctx = context(hooks)
      const history = historyApi(ctx)
      return {
        userAPI: { ...refused(NOT_ANSWERED.userAPI), ...userApi(ctx) },
        exerciseAPI: { ...refused(NOT_ANSWERED.exerciseAPI), ...exerciseApi(ctx, photos), ...history.exerciseAPI },
        workoutAPI: workoutApi(ctx),
        programAPI: programApi(ctx),
        weightAPI: weightApi(ctx),
        keptAPI: keptApi(ctx),
        statsAPI: { ...refused(NOT_ANSWERED.statsAPI), ...history.statsAPI },
        ...food,
        // The phone writes the one format a backup has; CSV is a server's.
        exportAPI: { download: ((format) => (format === 'csv' ? notAnswered() : write())) as Backend['exportAPI']['download'] },
        importAPI: refused(NOT_ANSWERED.importAPI),
      }
    },
  }
  return phone
}
