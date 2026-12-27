import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { createPhone } from './client'
import { PhoneDataError } from './errors'
import { Store } from './store'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'
import { STEPS, type Step } from './upgrades'

const temp = tempDir()

// A file as version 1 of the app left it: a person, one weigh-in, one deleted entry. Every later
// version has to open it. It is written once and never again:
//   WRITE_PHONE_FIXTURE=1 npx jest src/phone/upgrades.test.ts
const V1 = join(__dirname, 'fixtures', 'v1.phonedb')

if (process.env.WRITE_PHONE_FIXTURE) {
  it('writes the version 1 fixture', async () => {
    const path = temp('v1.db')
    const store = new Store(nodeSource(path), { steps: STEPS.slice(0, 1), now: () => new Date('2026-12-23T12:00:00.000Z') })
    await store.write(async (tx) => {
      await tx.setMeta('created_at', '2026-12-23T12:00:00.000Z')
      await tx.setMeta('in_use', '1')
      await tx.put({ kind: 'weight', uid: '11111111-1111-4111-8111-111111111111', day: '2026-12-23', at: '2026-12-23T12:00:00.000Z', body: { weight: 180 } })
      await tx.put({ kind: 'food', uid: '22222222-2222-4222-8222-222222222222', day: '2026-12-23', body: { name: 'Toast' } })
      await tx.delete('22222222-2222-4222-8222-222222222222')
    })
    await store.close()
    writeFileSync(V1, readFileSync(path))
  })
}

const version1 = () => {
  const path = temp('old.db')
  copyFileSync(V1, path)
  return path
}
const versionOf = async (path: string) => {
  const db = await nodeSource(path).open()
  try { return await db.userVersion() } finally { await db.close() }
}
const column: Step = async (db) => db.run('ALTER TABLE docs ADD COLUMN extra TEXT')
const broken: Step = async (db) => db.run('ALTER TABLE nothing ADD COLUMN extra TEXT')
const failure = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e)
  expect(err).toBeInstanceOf(PhoneDataError)
  return err as PhoneDataError
}

it('opens the version 1 file with everything in it', async () => {
  const store = new Store(nodeSource(version1()))
  expect(await store.read((tx) => tx.meta('created_at'))).toBe('2026-12-23T12:00:00.000Z')
  expect(await store.read((tx) => tx.list('weight'))).toMatchObject([{ n: 100000, body: { weight: 180 } }])
  expect(await store.read((tx) => tx.list('food', { deleted: true }))).toMatchObject([{ n: 100001, body: null }])
})

it('upgrades a file step by step, and keeps a copy of how it was', async () => {
  const path = version1()
  const store = new Store(nodeSource(path), { steps: [...STEPS, column] })
  expect(await store.read((tx) => tx.list('weight'))).toHaveLength(1)
  await store.close()
  expect(await versionOf(path)).toBe(STEPS.length + 1)
  expect(await versionOf(`${path}.before-upgrade`)).toBe(1)
})

it('version 2: nothing has been sent, and every moment is in the one form', async () => {
  const path = version1()
  const db = await nodeSource(path).open()
  await db.run("UPDATE docs SET edited_at = '2026-01-02T03:04:05Z' WHERE kind = 'weight'")
  await db.run("UPDATE docs SET deleted_at = '2026-01-02T03:04:05.123456Z', edited_at = 'never' WHERE kind = 'food'")
  await db.close()
  const store = new Store(nodeSource(path))
  expect(await store.read((tx) => tx.unsent(10))).toMatchObject([
    { kind: 'weight', edited_at: '2026-01-02T03:04:05.000Z' },
    { kind: 'food', edited_at: 'never', deleted_at: '2026-01-02T03:04:05.123Z' },
  ])
})

it('copies nothing for a new file', async () => {
  const path = temp('new.db')
  await new Store(nodeSource(path)).read(async () => null)
  expect(existsSync(`${path}.before-upgrade`)).toBe(false)
  expect(await versionOf(path)).toBe(STEPS.length)
})

it('a step that fails leaves the file whole, the earlier steps of the same upgrade too', async () => {
  const path = version1()
  const before = readFileSync(path)
  const store = new Store(nodeSource(path), { steps: [...STEPS, column, broken] })
  expect((await failure(store.read(async () => null))).reason).toBe('upgrade')
  // Again, as "Try again" does: the same answer, and still nothing changed.
  expect((await failure(store.write(async (tx) => tx.setMeta('in_use', '0')))).reason).toBe('upgrade')
  expect(readFileSync(path).equals(before)).toBe(true)
  // The version of the app that wrote it still opens the file.
  expect(await new Store(nodeSource(path), { steps: STEPS.slice(0, 1) }).read((tx) => tx.meta('in_use'))).toBe('1')
})

it('does not upgrade without the copy', async () => {
  const path = version1()
  const source = nodeSource(path)
  const store = new Store({ ...source, open: async () => ({ ...(await source.open()), backup: async () => { throw new Error('disk full') } }) }, { steps: [...STEPS, column] })
  expect((await failure(store.read(async () => null))).reason).toBe('upgrade')
  expect(await versionOf(path)).toBe(1)
})

it('refuses a database newer than the app, and touches nothing', async () => {
  const path = version1()
  await new Store(nodeSource(path), { steps: [...STEPS, column] }).read(async () => null)
  const newer = readFileSync(path)
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1' })
  expect((await failure(phone.find())).reason).toBe('newer')
  expect((await failure(phone.start())).reason).toBe('newer')
  expect((await failure(phone.rest())).reason).toBe('newer')
  expect(readFileSync(path).equals(newer)).toBe(true)
  // "Delete everything" works on what nothing can read.
  await phone.erase()
  expect(existsSync(path)).toBe(false)
  expect(await phone.find()).toBeNull()
})

it('a file that is no database is the same kind of failure', async () => {
  const path = temp('noise.db')
  writeFileSync(path, 'this is not a database, not even nearly one'.repeat(100))
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1' })
  expect((await failure(phone.find())).reason).toBe('unreadable')
})

const shapeOf = async (path: string) => {
  const db = await nodeSource(path).open()
  try { return await db.all('SELECT type, name, sql FROM sqlite_master ORDER BY type, name') } finally { await db.close() }
}

// A released step is never changed: a phone that has run it will not run it again. A new phone and one
// that came from version 1 must therefore end with the same database.
it('a new file has the shape of the version 1 file brought up to date', async () => {
  const fresh = temp('fresh.db')
  const old = version1()
  for (const path of [fresh, old]) await new Store(nodeSource(path)).read(async () => null)
  expect(await shapeOf(fresh)).toEqual(await shapeOf(old))
})

it.each([
  ['the next number is gone', "DELETE FROM meta WHERE key = 'next_n'"],
  ['the next number is nonsense', "UPDATE meta SET value = 'x' WHERE key = 'next_n'"],
  ['the person is gone and documents are not', "DELETE FROM meta WHERE key = 'created_at'"],
])('refuses a database where %s', async (_name, damage) => {
  const path = version1()
  const upToDate = new Store(nodeSource(path))
  await upToDate.read(async () => null)
  await upToDate.close()
  const db = await nodeSource(path).open()
  await db.run(damage)
  await db.close()
  const before = readFileSync(path)
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1' })
  expect((await failure(phone.find())).reason).toBe('unreadable')
  expect((await failure(phone.start())).reason).toBe('unreadable')
  expect(readFileSync(path).equals(before)).toBe(true)
  await phone.erase()
  expect(await phone.find()).toBeNull()
})
