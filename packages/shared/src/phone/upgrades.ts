import './marker'
import type { Sql, SqlDriver } from './driver'
import { PhoneDataError } from './errors'

// The database's shape, one step a version. Append only: a released step is never changed, because a
// phone that has run it will not run it again. PRAGMA user_version counts the steps a file has had.

export type Step = (db: Sql) => Promise<void>

const statements = (...list: string[]): Step => async (db) => {
  for (const sql of list) await db.run(sql)
}

/** Numbers given by the phone start here; the bundled exercises are numbered below. */
export const FIRST_NUMBER = 100000

export const STEPS: readonly Step[] = [
  statements(
    `CREATE TABLE docs (
      uid TEXT PRIMARY KEY,
      n INTEGER NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      day TEXT,
      at TEXT,
      body TEXT NOT NULL,
      edited_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    'CREATE INDEX docs_kind_day ON docs (kind, day)',
    'CREATE INDEX docs_kind_at ON docs (kind, at)',
    'CREATE TABLE kept (key TEXT PRIMARY KEY, body TEXT, at TEXT)',
    'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)',
    `INSERT INTO meta (key, value) VALUES ('next_n', '${FIRST_NUMBER}')`,
  ),
  // Which documents a server that keeps phones in step has not taken yet (store.ts, UNSENT), and every
  // moment in the one form that sorts as text: a loaded file could bring others.
  statements(
    'ALTER TABLE docs ADD COLUMN unsent INTEGER NOT NULL DEFAULT 1',
    // The edited_at of the last version that is known to have been on a server.
    'ALTER TABLE docs ADD COLUMN taken_at TEXT',
    'CREATE INDEX docs_unsent ON docs (n) WHERE unsent = 1',
    ...['edited_at', 'deleted_at'].map((column) => `UPDATE docs SET ${column} = strftime('%Y-%m-%dT%H:%M:%fZ', ${column})
      WHERE strftime('%Y-%m-%dT%H:%M:%fZ', ${column}) IS NOT NULL`),
  ),
]

/** Brings a database up to this version of the app, or leaves it exactly as it was. */
export async function upgrade(db: SqlDriver, steps: readonly Step[] = STEPS): Promise<void> {
  let from: number
  try {
    from = await db.userVersion()
  } catch (err) {
    throw new PhoneDataError('unreadable', err)
  }
  if (from > steps.length) throw new PhoneDataError('newer')
  if (from === steps.length) return
  try {
    // A new file holds nothing to copy.
    if (from > 0) await db.backup()
    await db.transaction(async () => {
      for (const step of steps.slice(from)) await step(db)
      await db.run(`PRAGMA user_version = ${steps.length}`)
    })
  } catch (err) {
    throw new PhoneDataError('upgrade', err)
  }
}
