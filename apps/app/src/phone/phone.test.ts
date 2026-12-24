import { mkdtempSync, rmSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { phone } from '.'

// The app's own wiring, on Node's SQLite standing in for expo-sqlite, call for call.
const dir = mkdtempSync(join(tmpdir(), 'lyftr-expo-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

jest.mock('expo-sqlite', () => {
  const sqlite = process.getBuiltinModule('node:sqlite')
  const fs = jest.requireActual('fs')
  const file = (name: string) => `${(globalThis as { phoneDir?: string }).phoneDir}/${name}`
  return {
    openDatabaseAsync: async (name: string) => {
      const db = new sqlite.DatabaseSync(file(name))
      const self = {
        raw: db,
        runAsync: async (sql: string, params: []) => db.prepare(sql).run(...params),
        getAllAsync: async (sql: string, params: []) => db.prepare(sql).all(...params),
        getFirstAsync: async (sql: string, params: [] = []) => db.prepare(sql).get(...params) ?? null,
        withTransactionAsync: async (task: () => Promise<void>) => {
          db.exec('BEGIN')
          try { await task(); db.exec('COMMIT') } catch (e) { db.exec('ROLLBACK'); throw e }
        },
        closeAsync: async () => db.close(),
      }
      return self
    },
    backupDatabaseAsync: async () => {},
    deleteDatabaseAsync: async (name: string) => fs.rmSync(file(name)),
  }
})
;(globalThis as { phoneDir?: string }).phoneDir = dir

it('keeps a person, answers from the bundled list and removes everything', async () => {
  const mine = phone!
  expect(await mine.find()).toBeNull()
  await mine.start()
  const api = mine.backend({ onHistoryChanged: () => {} })
  const [bench] = await api.exerciseAPI.list({ q: 'barbell bench press' })
  expect(bench.id).toBeLessThan(100000)
  expect((await api.exerciseAPI.list()).length).toBe(50)
  expect((await api.exerciseAPI.list({ limit: 2000 })).length).toBeGreaterThanOrEqual(873)
  const own = await api.exerciseAPI.create({ name: 'Wall Sit', muscle_group: 'quadriceps' })
  expect((await mine.find())?.inUse).toBe(true)
  expect(await api.exerciseAPI.get(own.id)).toEqual(own)
  await mine.erase()
  expect(existsSync(join(dir, 'lyftr.db'))).toBe(false)
  expect(existsSync(join(dir, 'lyftr-before-upgrade.db'))).toBe(false)
})
