import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { expoSource } from './expoDriver'
import { phone } from '.'

// The app's own wiring, on Node's SQLite standing in for expo-sqlite, call for call.
const dir = mkdtempSync(join(tmpdir(), 'lyftr-expo-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const mockLog: string[] = []
jest.mock('expo-sqlite', () => {
  const log = { push: (line: string) => mockLog.push(line) }
  const sqlite = process.getBuiltinModule('node:sqlite')
  const fs = jest.requireActual('fs')
  const file = (name: string) => `${(globalThis as { phoneDir?: string }).phoneDir}/${name}`
  return {
    openDatabaseAsync: async (name: string) => {
      const db = new sqlite.DatabaseSync(file(name))
      const self = {
        raw: db,
        name,
        runAsync: async (sql: string, params: []) => db.prepare(sql).run(...params),
        getAllAsync: async (sql: string, params: []) => db.prepare(sql).all(...params),
        getFirstAsync: async (sql: string, params: [] = []) => db.prepare(sql).get(...params) ?? null,
        withTransactionAsync: async (task: () => Promise<void>) => {
          db.exec('BEGIN')
          try { await task(); db.exec('COMMIT') } catch (e) { db.exec('ROLLBACK'); throw e }
        },
        execAsync: async (sql: string) => { log.push(`${name}: ${sql}`); db.exec(sql) },
        closeAsync: async () => db.close(),
      }
      return self
    },
    backupDatabaseAsync: async ({ sourceDatabase, destDatabase }: { sourceDatabase: { raw: never }; destDatabase: { name: string } }) => {
      await sqlite.backup(sourceDatabase.raw, file(destDatabase.name))
    },
    deleteDatabaseAsync: async (name: string) => {
      log.push(`delete ${name}`)
      fs.rmSync(file(name))
    },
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

it('makes its copy over a damaged old one', async () => {
  writeFileSync(join(dir, 'lyftr-before-upgrade.db'), 'no database at all, only noise'.repeat(200))
  const db = await expoSource.open()
  await db.run('CREATE TABLE IF NOT EXISTS t (x)')
  await db.backup()
  await db.close()
  await expoSource.remove()
  expect(existsSync(join(dir, 'lyftr-before-upgrade.db'))).toBe(false)
})

// Killed between the two, the app must not find nobody beside a full copy.
it('removes the copy before the database', async () => {
  mockLog.length = 0
  await expoSource.remove()
  expect(mockLog.filter((l) => l.startsWith('delete'))).toEqual(['delete lyftr-before-upgrade.db', 'delete lyftr.db'])
})

it('asks for a full flush to the disk, which iOS alone needs', async () => {
  mockLog.length = 0
  await (await expoSource.open()).close()
  expect(mockLog).toContain('lyftr.db: PRAGMA fullfsync = ON')
  await expoSource.remove()
})

it('reads the list only when it is first needed', () => {
  jest.isolateModules(() => {
    const read = jest.fn()
    jest.doMock('../../assets/exercises.json', () => { read(); return { exercises: [] } })
    require('.')
    expect(read).not.toHaveBeenCalled()
    jest.dontMock('../../assets/exercises.json')
  })
})
