import './marker'
import { uuidV4 } from '../utils/uuid'
import type { Sql, SqlDriver, SqlSource, SqlValue } from './driver'
import { PhoneDataError } from './errors'
import { STEPS, upgrade, type Step } from './upgrades'

// The documents on the phone. One place reads and writes the database, one job at a time, so that no
// read sees half a write and a write that fails, or is killed, leaves nothing behind.

export type Kind = 'workout' | 'program' | 'weight' | 'food' | 'favourite' | 'own_food' | 'exercise' | 'tracking' | 'settings'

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
  get<B>(uid: string, opts?: { deleted?: boolean }): Promise<Doc<B> | null>
  byNumber<B>(kind: Kind, n: number): Promise<Doc<B> | null>
  /** Oldest first: by day, then instant, then number. */
  list<B>(kind: Kind, query?: ListQuery): Promise<Doc<B>[]>
}

export interface Writer extends Reader {
  setMeta(key: string, value: string): Promise<void>
  /** A new number, for a document or for a day, exercise or set inside one. Kept with the write. */
  nextNumber(): number
  /** Writes a whole document. A uid that is there keeps its number; without one, a new uid. */
  put<B>(doc: { kind: Kind; uid?: string; day?: string | null; at?: string | null; body: B }): Promise<Doc<B>>
  /** Marks it deleted and empties it. False when there was nothing to delete. */
  delete(uid: string): Promise<boolean>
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

const COLUMNS = 'uid, n, kind, day, at, body, edited_at, deleted_at'

const docOf = <B>(row: Row): Doc<B> => ({ ...row, body: (row.deleted_at ? null : JSON.parse(row.body)) as B })

function reader(db: Sql): Reader {
  const one = async <B>(where: string, params: SqlValue[]) => {
    const row = await db.get<Row>(`SELECT ${COLUMNS} FROM docs WHERE ${where}`, params)
    return row ? docOf<B>(row) : null
  }
  return {
    meta: async (key) => (await db.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]))?.value ?? null,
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
  }
}

export interface StoreOptions {
  now?: () => Date
  steps?: readonly Step[]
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
    return run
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
    } catch (err) {
      // Closed again, so that "try again" starts from the file.
      await db.close().catch(() => {})
      throw err
    }
    return (this.db = db)
  }

  read<T>(task: (tx: Reader) => Promise<T>): Promise<T> {
    return this.queued(async () => task(reader(await this.opened())))
  }

  /** Everything `task` writes is kept together, or none of it. */
  write<T>(task: (tx: Writer) => Promise<T>): Promise<T> {
    return this.queued(async () => {
      const db = await this.opened()
      return db.transaction(async () => {
        const read = reader(db)
        const first = Number(await read.meta('next_n'))
        let next = first
        const now = (this.options.now?.() ?? new Date()).toISOString()
        const tx: Writer = {
          ...read,
          setMeta: (key, value) => db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]),
          nextNumber: () => next++,
          put: async <B>(doc: { kind: Kind; uid?: string; day?: string | null; at?: string | null; body: B }) => {
            const uid = doc.uid ?? uuidV4()
            const held = await db.get<{ n: number; kind: Kind }>('SELECT n, kind FROM docs WHERE uid = ?', [uid])
            if (held && held.kind !== doc.kind) throw new Error(`document ${uid} is a ${held.kind}, not a ${doc.kind}`)
            const out: Doc<B> = {
              uid,
              n: held?.n ?? tx.nextNumber(),
              kind: doc.kind,
              day: doc.day ?? null,
              at: doc.at ?? null,
              body: doc.body,
              edited_at: now,
              deleted_at: null,
            }
            await db.run(
              `INSERT INTO docs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
               ON CONFLICT (uid) DO UPDATE SET day = excluded.day, at = excluded.at, body = excluded.body,
                 edited_at = excluded.edited_at, deleted_at = NULL`,
              [out.uid, out.n, out.kind, out.day, out.at, JSON.stringify(out.body), out.edited_at],
            )
            return out
          },
          delete: async (uid) => {
            if (!(await read.get(uid))) return false
            await db.run("UPDATE docs SET body = '', edited_at = ?, deleted_at = ? WHERE uid = ?", [now, now, uid])
            return true
          },
        }
        const result = await task(tx)
        if (next !== first) await tx.setMeta('next_n', String(next))
        return result
      })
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

  close(): Promise<void> {
    return this.queued(async () => {
      const db = this.db
      this.db = null
      await db?.close()
    })
  }
}
