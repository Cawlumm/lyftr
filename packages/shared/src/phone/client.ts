import './marker'
import { phoneError, type Backend, type Phone } from '../backend'
import type { ServerInfo } from '../client'
import { i18n } from '../i18n'
import type { CatalogExercise, PhoneContext } from './context'
import type { SqlSource } from './driver'
import { PhoneDataError, refusal } from './errors'
import { exerciseApi } from './exercises'
import { userApi, userOf } from './settings'
import { Store, type Reader, type StoreOptions, type Writer } from './store'

// The phone as the app is given it (backend.ts): the person, and an answer for every call of the
// client. Each area answers in a file of its own; what none answers yet, or ever, is in NOT_ANSWERED.

/** Why a call has no answer on the phone: whose work it still is, `later` (hidden until then), or
 *  `never` (the phone has no use for it). `7` is the backup slice. */
type When = '4b' | '5' | '7' | 'later' | 'never'

const NOT_ANSWERED = {
  userAPI: { deleteAccount: 'never', changeEmail: 'never', changePassword: 'never' },
  workoutAPI: {
    summaries: '4b', summary: '4b', list: '4b', get: '4b', create: '4b', update: '4b', delete: '4b',
    updateInfo: '4b', addSet: '4b', updateSet: '4b', removeSet: '4b',
  },
  programAPI: {
    list: '4b', get: '4b', create: '4b', update: '4b', delete: '4b', createStarter: '4b', resolveSuggestions: '4b',
    rounds: '4b', updateInfo: '4b', orderDays: '4b', addDay: '4b', updateDay: '4b', removeDay: '4b', restoreDay: '4b',
    addExercises: '4b', updateExercise: '4b', removeExercise: '4b', restoreExercise: '4b', orderExercises: '4b',
  },
  exerciseAPI: {
    lastSets: '4b', getSummary: '4b', getProgress: '4b', getWorkouts: '4b',
    usage: 'later', merge: 'later', uploadPhoto: 'later', deletePhoto: 'later', photo: 'later',
    getPRs: 'never', getHistory: 'never', cacheStatus: 'never', refreshCache: 'never',
  },
  weightAPI: { list: '4b', get: '4b', log: '4b', update: '4b', delete: '4b', stats: '4b' },
  statsAPI: { bests: '4b', year: 'later', progress: 'never' },
  foodAPI: {
    usual: '5', deleteOwn: '5', list: '5', log: '5', get: '5', update: '5', delete: '5', stats: '5', history: '5',
    search: '5', barcode: '5',
  },
  savedFoodsAPI: { list: '5', create: '5', delete: '5' },
  exportAPI: { download: '7' },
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
  demo_mode: false,
  invite_required: false,
  custom_exercises: true,
  custom_exercise_photos: false,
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
}

/** As long as a server is waited for when the phone is asked at the start (PHONE_WAIT_MS). */
const CALL_WAIT_MS = 10_000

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

export function createPhone({ source, catalogue, version, waitMs = CALL_WAIT_MS, ...options }: PhoneOptions): Phone {
  let list: readonly CatalogExercise[] | undefined
  const store = new Store(source, options)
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

  const context = (hooks: Parameters<Phone['backend']>[0]): PhoneContext => ({
    read: (task) => held.read(async (tx) => { await present(tx); return task(tx) }),
    write: (task) => held.write(async (tx) => { await present(tx); return task(tx) }),
    get catalogue() { return (list ??= catalogue()) },
    now,
    locale: () => i18n.resolvedLanguage ?? 'en',
    logged: async () => new Map(),
    onHistoryChanged: hooks.onHistoryChanged,
  })

  return {
    info: { name: 'Lyftr', version, ...flags },

    find: () => store.read(async (tx) => {
      const created = await createdAt(tx)
      // "In use" is kept in the database: an iPhone backup brings it back, and leaves AsyncStorage out.
      return created ? { user: userOf(created), inUse: (await tx.meta('in_use')) === '1' } : null
    }),

    // Safe twice, and safe to land after whoever asked stopped waiting: the store does jobs in the
    // order asked, so what was asked for last holds.
    start: () => store.write(async (tx) => {
      let created = await createdAt(tx)
      if (!created) {
        const at = now()
        await tx.setMeta('created_at', (created = at.toISOString()))
        // A new person's numbers begin at the clock, so that they are not those of a person removed
        // before: what the app keeps under its own owner is kept by number.
        await tx.setMeta('next_n', String(Math.max(at.getTime(), Number(await tx.meta('next_n')))))
      }
      await tx.setMeta('in_use', '1')
      return userOf(created)
    }),

    rest: () => store.write(async (tx) => {
      if (await tx.meta('created_at')) await tx.setMeta('in_use', '0')
    }),

    erase: () => store.erase(),

    backend: (hooks): Backend => {
      const ctx = context(hooks)
      return {
        userAPI: { ...refused(NOT_ANSWERED.userAPI), ...userApi(ctx) },
        exerciseAPI: { ...refused(NOT_ANSWERED.exerciseAPI), ...exerciseApi(ctx) },
        workoutAPI: refused(NOT_ANSWERED.workoutAPI),
        programAPI: refused(NOT_ANSWERED.programAPI),
        weightAPI: refused(NOT_ANSWERED.weightAPI),
        statsAPI: refused(NOT_ANSWERED.statsAPI),
        foodAPI: refused(NOT_ANSWERED.foodAPI),
        savedFoodsAPI: refused(NOT_ANSWERED.savedFoodsAPI),
        exportAPI: refused(NOT_ANSWERED.exportAPI),
        importAPI: refused(NOT_ANSWERED.importAPI),
      }
    },
  }
}
