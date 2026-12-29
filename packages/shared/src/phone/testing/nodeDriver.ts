import '../marker'
import { existsSync, mkdirSync, renameSync, rmSync } from 'fs'
import type { DatabaseSync } from 'node:sqlite'
import type { SqlSource, SqlValue } from '../driver'

// The phone's database on Node's own SQLite, for tests. Asked for through the process: Jest's module
// loader does not know `node:sqlite`.
const sqlite = () => process.getBuiltinModule('node:sqlite')

export function nodeSource(path: string): SqlSource {
  const copy = `${path}.before-upgrade`
  return {
    open: async () => {
      const db: DatabaseSync = new (sqlite().DatabaseSync)(path)
      const run = async (sql: string, params: SqlValue[] = []) => { db.prepare(sql).run(...params) }
      return {
        run,
        all: async <T>(sql: string, params: SqlValue[] = []) => db.prepare(sql).all(...params) as T[],
        get: async <T>(sql: string, params: SqlValue[] = []) => (db.prepare(sql).get(...params) as T | undefined) ?? null,
        transaction: async (task) => {
          await run('BEGIN IMMEDIATE')
          try {
            const result = await task()
            await run('COMMIT')
            return result
          } catch (err) {
            // SQLite may have rolled back by itself; the first error is the one to tell.
            await run('ROLLBACK').catch(() => {})
            throw err
          }
        },
        userVersion: async () => Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version),
        backup: async () => {
          rmSync(copy, { force: true })
          await sqlite().backup(db, copy)
        },
        close: async () => db.close(),
      }
    },
    // As the app's side: a folder of its own for each, so none is ever written over.
    setAside: async () => {
      let n = 1
      while (existsSync(`${path}.aside/${n}`)) n++
      mkdirSync(`${path}.aside/${n}`, { recursive: true })
      for (const [file, as] of [[path, 'db'], [`${path}-journal`, 'db-journal']]) {
        if (existsSync(file)) renameSync(file, `${path}.aside/${n}/${as}`)
      }
    },
    remove: async () => {
      for (const file of [path, `${path}-journal`, copy, `${path}.aside`]) rmSync(file, { force: true, recursive: true })
    },
  }
}
