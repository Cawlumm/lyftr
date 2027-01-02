import './marker'
import { uuidV4 } from '../utils/uuid'
import type { Sql, SqlDriver, SqlSource, SqlValue } from './driver'
import { asPhoneFailure, PhoneDataError } from './errors'
import { ordered } from './syncText'
import { FIRST_NUMBER, STEPS, upgrade, type Step } from './upgrades'

// The documents on the phone. One place reads and writes the database, one job at a time, so that no
// read sees half a write and a write that fails, or is killed, leaves nothing behind.

export type Kind = 'workout' | 'program' | 'weight' | 'food' | 'favourite' | 'own_food' | 'exercise' | 'tracking' | 'settings' | 'week_number' | 'pause' | 'goal' | 'week_change' | 'photo'

export interface Doc<B> {
  /** Never changes, the same everywhere. */
  uid: string
  /** The number the screens use. Private to this phone. */
  n: number
  kind: Kind
  day: string | null
  at: string | null
  body: B
  edited_at: string
  /** Set on a deleted document, whose body is then gone (null). */
  deleted_at: string | null
}

export interface ListQuery {
  /** Calendar days, both ends included. */
  from?: string
  to?: string
  /** Instants (UTC, ISO): at or after `since`, before `until`. */
  since?: string
  until?: string
  /** Deleted documents too. */
  deleted?: boolean
}

export interface Reader {
  meta(key: string): Promise<string | null>
  /** Whether there is any document, deleted ones too. */
  holdsDocuments(): Promise<boolean>
  get<B>(uid: string, opts?: { deleted?: boolean }): Promise<Doc<B> | null>
  byNumber<B>(kind: Kind, n: number): Promise<Doc<B> | null>
  /** Oldest first: by day, then instant, then number. */
  list<B>(kind: Kind, query?: ListQuery): Promise<Doc<B>[]>
  /** A looked-up product in the `kept` table, which is no document and may be thrown away. */
  kept(key: string): Promise<{ body: string; at: string } | null>
  /** Every document of every kind, deleted ones too, by number: what a backup file holds. */
  every(): Promise<Doc<unknown>[]>
  /** The meta keys that begin so. */
  metaKeys(prefix: string): Promise<string[]>
  /** The oldest documents no server has taken yet, deleted ones too. */
  unsent(limit: number, kind?: Kind): Promise<Doc<unknown>[]>
  /** The moment of the last version of a document that other phones may have. */
  takenAt(uid: string): Promise<string | null>
  countUnsent(): Promise<{ waiting: number; refused: number }>
}

/** What a server that keeps phones in step knows of a document (sync.ts). `refused`: it will not take
 *  this version, and the next edit is sent again. */
export const UNSENT = { taken: 0, waiting: 1, refused: 2 } as const
export type Unsent = (typeof UNSENT)[keyof typeof UNSENT]

export interface Writer extends Reader {
  setMeta(key: string, value: string): Promise<void>
  /** A new number, for a document or for a day, exercise or set inside one. Kept with the write. */
  nextNumber(): number
  keep(key: string, body: string, at: string): Promise<void>
  /** Drops all but the newest `count` kept rows. */
  prune(count: number): Promise<void>
  /** Writes a whole document: an edit the person made, which takes a later moment than what it replaces,
   *  whatever the clock or `edited_at` says. The same again without `edited_at` is no edit. A uid that is there keeps its number; without one, a new uid. */
  put<B>(doc: { kind: Kind; uid?: string; day?: string | null; at?: string | null; body: B; edited_at?: string }): Promise<Doc<B>>
  /** Writes what follows from something else and nobody chose (docs/guides/sync.md). It takes the moment
   *  just after what it replaces, or the oldest one, so that it stands over no edit made since. */
  derive<B>(doc: { kind: Kind; uid?: string; day?: string | null; at?: string | null; body: B }): Promise<Doc<B>>
  /** Keeps the mark of a document deleted elsewhere; nothing when the uid is held. */
  bury(kind: Kind, uid: string, deletedAt: string): Promise<void>
  /** Marks it deleted and empties it. False when there was nothing to delete. */
  delete(uid: string): Promise<boolean>
  /** For sync.ts only: writes a document as it is given, its moments and a deletion with it. */
  place(doc: Omit<Doc<unknown>, 'n'>, unsent: Unsent): Promise<void>
  /** Changes only this phone's own numbers inside a body. No edit. */
  refit(uid: string, body: unknown): Promise<void>
  /** Notes what a server said of the version edited at that moment; nothing if it was edited since. */
  mark(uid: string, editedAt: string, unsent: Unsent): Promise<void>
  /** No server is known to have anything. */
  unsendAll(): Promise<void>
}

interface Row {
  uid: string
  n: number
  kind: Kind
  day: string | null
  at: string | null
  body: string
  edited_at: string
  deleted_at: string | null
}

const FORM = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

/** A moment in the one form that sorts as text, or null. */
const inForm = (at: string | undefined): string | null => {
  if (!at || Number.isNaN(Date.parse(at))) return null
  const iso = new Date(at).toISOString()
  return FORM.test(iso) ? iso : null
}

/** Of a document nobody edited. */
const NO_EDIT = '1970-01-01T00:00:00.000Z'

/** The next moment after one. */
export const justAfter = (at: string): string => new Date(Date.parse(at) + 1).toISOString()

const after = (at: string, held: string | undefined) => (held && at <= held ? justAfter(held) : at)

const COLUMNS = 'uid, n, kind, day, at, body, edited_at, deleted_at'

const docOf = <B>(row: Row): Doc<B> => ({ ...row, body: (row.deleted_at ? null : JSON.parse(row.body)) as B })

function reader(db: Sql): Reader {
  const one = async <B>(where: string, params: SqlValue[]) => {
    const row = await db.get<Row>(`SELECT ${COLUMNS} FROM docs WHERE ${where}`, params)
    return row ? docOf<B>(row) : null
  }
  return {
    meta: async (key) => (await db.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]))?.value ?? null,
    holdsDocuments: async () => !!(await db.get('SELECT 1 AS one FROM docs LIMIT 1')),
    kept: async (key) => (await db.get<{ body: string; at: string }>('SELECT body, at FROM kept WHERE key = ?', [key])) ?? null,
    get: (uid, opts) => one(`uid = ?${opts?.deleted ? '' : ' AND deleted_at IS NULL'}`, [uid]),
    byNumber: (kind, n) => one('n = ? AND kind = ? AND deleted_at IS NULL', [n, kind]),
    list: async <B>(kind: Kind, q: ListQuery = {}) => {
      const where = ['kind = ?']
      const params: SqlValue[] = [kind]
      for (const [clause, value] of [['day >= ?', q.from], ['day <= ?', q.to], ['at >= ?', q.since], ['at < ?', q.until]] as const) {
        if (value !== undefined) { where.push(clause); params.push(value) }
      }
      if (!q.deleted) where.push('deleted_at IS NULL')
      const rows = await db.all<Row>(`SELECT ${COLUMNS} FROM docs WHERE ${where.join(' AND ')} ORDER BY day, at, n`, params)
      return rows.map((row) => docOf<B>(row))
    },
    every: async () => (await db.all<Row>(`SELECT ${COLUMNS} FROM docs ORDER BY n`)).map((row) => docOf(row)),
    metaKeys: async (prefix) =>
      (await db.all<{ key: string }>('SELECT key FROM meta WHERE substr(key, 1, ?) = ?', [prefix.length, prefix])).map((r) => r.key),
    unsent: async (limit, kind) => (await db.all<Row>(
      `SELECT ${COLUMNS} FROM docs WHERE unsent = 1${kind ? ' AND kind = ?' : ''} ORDER BY n LIMIT ?`, kind ? [kind, limit] : [limit],
    )).map((row) => docOf(row)),
    takenAt: async (uid) => (await db.get<{ taken_at: string | null }>('SELECT taken_at FROM docs WHERE uid = ?', [uid]))?.taken_at ?? null,
    countUnsent: async () => {
      const rows = await db.all<{ unsent: Unsent; count: number }>('SELECT unsent, count(*) AS count FROM docs WHERE unsent <> 0 GROUP BY unsent')
      const of = (state: Unsent) => rows.find((r) => r.unsent === state)?.count ?? 0
      return { waiting: of(UNSENT.waiting), refused: of(UNSENT.refused) }
    },
  }
}

// The database as one task sees it. A native database answers later than it is asked, so statements
// can still be on their way when the task ends; they have to be over before the commit or the
// rollback, or they would be kept on their own. Nothing can be asked once the task has ended.
function scope(db: SqlDriver) {
  const running = new Set<Promise<unknown>>()
  let over = false
  let failed: { error: unknown } | null = null
  const check = () => {
    if (over) throw new Error('the task this belongs to has ended')
  }
  const track = <T>(statement: () => Promise<T>): Promise<T> => {
    if (over) return Promise.reject(new Error('the task this belongs to has ended'))
    const run = statement()
    running.add(run)
    run.then(() => running.delete(run), (error) => { failed ??= { error }; running.delete(run) })
    return run
  }
  const sql: Sql = {
    run: (text, params) => track(() => db.run(text, params)),
    all: <T>(text: string, params?: SqlValue[]) => track(() => db.all<T>(text, params)),
    get: <T>(text: string, params?: SqlValue[]) => track(() => db.get<T>(text, params)),
  }
  // Until nothing is on its way, what a finished statement asks next included.
  const settled = async () => {
    while (running.size) await Promise.allSettled([...running])
  }
  const run = async <T>(task: () => Promise<T>): Promise<T> => {
    try {
      const result = await task()
      await settled()
      if (failed) throw failed.error
      return result
    } finally {
      // After a failure nothing more is started; what already is, is waited for.
      over = true
      await settled()
    }
  }
  return { sql, check, run }
}

export interface StoreOptions {
  now?: () => Date
  steps?: readonly Step[]
  /** After a write that changed a document here, once it is kept. */
  onEdited?: () => void
}

// Without the next number the phone would give numbers already in use, the bundled list's too.
async function checkNumbers(db: SqlDriver) {
  let next: number
  try {
    next = Number((await db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'next_n'"))?.value)
  } catch (err) {
    throw new PhoneDataError('unreadable', err)
  }
  if (!Number.isSafeInteger(next) || next < FIRST_NUMBER) throw new PhoneDataError('unreadable')
}

export class Store {
  private db: SqlDriver | null = null
  private last: Promise<unknown> = Promise.resolve()

  constructor(private readonly source: SqlSource, private readonly options: StoreOptions = {}) {}

  // Every job waits for the one before it, in the order it was asked for. A call that the app stopped
  // waiting for still runs, and runs before what was asked after it.
  private queued<T>(job: () => Promise<T>): Promise<T> {
    const run = this.last.then(job, job)
    this.last = run.then(() => {}, () => {})
    return run.catch((err) => { throw asPhoneFailure(err) })
  }

  private async opened(): Promise<SqlDriver> {
    if (this.db) return this.db
    let db: SqlDriver
    try {
      db = await this.source.open()
    } catch (err) {
      throw new PhoneDataError('unreadable', err)
    }
    try {
      await upgrade(db, this.options.steps ?? STEPS)
      await checkNumbers(db)
    } catch (err) {
      // Closed again, so that "try again" starts from the file.
      await db.close().catch(() => {})
      throw err
    }
    return (this.db = db)
  }

  read<T>(task: (tx: Reader) => Promise<T>): Promise<T> {
    return this.queued(async () => {
      const { sql, run } = scope(await this.opened())
      return run(() => task(reader(sql)))
    })
  }

  /** Everything `task` writes is kept together, or none of it. */
  write<T>(task: (tx: Writer) => Promise<T>): Promise<T> {
    let edited = false
    return this.queued(async () => {
      const db = await this.opened()
      const result = await db.transaction(async () => {
        const { sql, check, run } = scope(db)
        const read = reader(sql)
        const first = Number(await read.meta('next_n'))
        let next = first
        const now = (this.options.now?.() ?? new Date()).toISOString()
        const tx: Writer = {
          ...read,
          keep: (key, body, at) => sql.run('INSERT INTO kept (key, body, at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET body = excluded.body, at = excluded.at', [key, body, at]),
          prune: (count) => sql.run('DELETE FROM kept WHERE key NOT IN (SELECT key FROM kept ORDER BY at DESC, key LIMIT ?)', [count]),
          setMeta: (key, value) => sql.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]),
          nextNumber: () => { check(); return next++ },
          put: async <B>(doc: { kind: Kind; uid?: string; day?: string | null; at?: string | null; body: B; edited_at?: string }) => {
            const uid = doc.uid ?? uuidV4()
            const held = await sql.get<Row>(`SELECT ${COLUMNS} FROM docs WHERE uid = ?`, [uid])
            if (held && held.kind !== doc.kind) throw new Error(`document ${uid} is a ${held.kind}, not a ${doc.kind}`)
            const out: Doc<B> = {
              uid,
              n: held?.n ?? tx.nextNumber(),
              kind: doc.kind,
              day: doc.day ?? null,
              at: doc.at ?? null,
              body: doc.body,
              edited_at: after(inForm(doc.edited_at) ?? now, held?.edited_at),
              deleted_at: null,
            }
            // Saved as it was: no edit, unless the caller says when it was made.
            if (held && !held.deleted_at && !doc.edited_at && held.day === out.day && held.at === out.at
              && ordered(JSON.parse(held.body)) === ordered(out.body)) return { ...out, edited_at: held.edited_at }
            await sql.run(
              `INSERT INTO docs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
               ON CONFLICT (uid) DO UPDATE SET day = excluded.day, at = excluded.at, body = excluded.body,
                 edited_at = excluded.edited_at, deleted_at = NULL, unsent = 1`,
              [out.uid, out.n, out.kind, out.day, out.at, JSON.stringify(out.body), out.edited_at],
            )
            edited = true
            return out
          },
          derive: async (doc) => {
            const held = doc.uid ? await read.get(doc.uid) : null
            if (held && held.day === (doc.day ?? null) && held.at === (doc.at ?? null) && ordered(held.body) === ordered(doc.body)) return { ...held, body: doc.body }
            return tx.put({ ...doc, edited_at: NO_EDIT })
          },
          bury: async (kind, uid, deletedAt) => {
            if (await sql.get('SELECT 1 AS one FROM docs WHERE uid = ?', [uid])) return
            await sql.run(`INSERT INTO docs (${COLUMNS}) VALUES (?, ?, ?, NULL, NULL, '', ?, ?)`, [uid, tx.nextNumber(), kind, inForm(deletedAt) ?? now, inForm(deletedAt) ?? now])
            edited = true
          },
          delete: async (uid) => {
            const held = await read.get(uid)
            if (!held) return false
            const at = after(now, held.edited_at)
            await sql.run("UPDATE docs SET body = '', edited_at = ?, deleted_at = ?, unsent = 1 WHERE uid = ?", [at, at, uid])
            edited = true
            return true
          },
          place: async (doc, unsent) => {
            const held = await sql.get<{ n: number }>('SELECT n FROM docs WHERE uid = ?', [doc.uid])
            await sql.run(
              `INSERT INTO docs (${COLUMNS}, unsent, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (uid) DO UPDATE SET kind = excluded.kind, day = excluded.day, at = excluded.at, body = excluded.body,
                 edited_at = excluded.edited_at, deleted_at = excluded.deleted_at, unsent = excluded.unsent, taken_at = coalesce(excluded.taken_at, taken_at)`,
              [doc.uid, held?.n ?? tx.nextNumber(), doc.kind, doc.day, doc.at, doc.deleted_at ? '' : JSON.stringify(doc.body), doc.edited_at, doc.deleted_at, unsent, unsent === UNSENT.taken ? doc.edited_at : null],
            )
          },
          refit: (uid, body) => sql.run('UPDATE docs SET body = ? WHERE uid = ? AND deleted_at IS NULL', [JSON.stringify(body), uid]),
          mark: async (uid, editedAt, unsent) => {
            if (unsent === UNSENT.taken) await sql.run('UPDATE docs SET taken_at = ? WHERE uid = ?', [editedAt, uid])
            await sql.run('UPDATE docs SET unsent = ? WHERE uid = ? AND edited_at = ?', [unsent, uid, editedAt])
          },
          unsendAll: () => sql.run('UPDATE docs SET unsent = 1 WHERE unsent <> 1'),
        }
        const result = await run(() => task(tx))
        if (next !== first) await db.run("UPDATE meta SET value = ? WHERE key = 'next_n'", [String(next)])
        return result
      })
      if (edited) this.options.onEdited?.()
      return result
    })
  }

  /** Removes the file and its copy, without reading them: it works on a database nothing can open. */
  erase(): Promise<void> {
    return this.queued(async () => {
      const db = this.db
      this.db = null
      await db?.close()
      await this.source.remove()
    })
  }

  /** Puts the file away under another name, unread, so that a new one can begin. */
  setAside(): Promise<void> {
    return this.queued(async () => {
      const db = this.db
      this.db = null
      await db?.close().catch(() => {})
      await this.source.setAside()
    })
  }

  close(): Promise<void> {
    return this.queued(async () => {
      const db = this.db
      this.db = null
      await db?.close()
    })
  }
}
