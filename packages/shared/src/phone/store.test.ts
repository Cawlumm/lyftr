import { copyFileSync, existsSync, readFileSync } from 'fs'
import type { SqlDriver, SqlSource } from './driver'
import { Store, type ListQuery } from './store'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'
import { FIRST_NUMBER } from './upgrades'

const temp = tempDir()
const fresh = () => new Store(nodeSource(temp('a.db')))

/** The source, and a hand on the driver the store is using. */
const watched = (path: string) => {
  const inner = nodeSource(path)
  const held: { db?: SqlDriver } = {}
  const source: SqlSource = { ...inner, open: async () => (held.db = await inner.open()) }
  return { source, held }
}

describe('documents', () => {
  it('writes, reads and replaces a whole document, keeping its number', async () => {
    let now = '2026-03-01T10:00:00.000Z'
    const store = new Store(nodeSource(temp('a.db')), { now: () => new Date(now) })
    const made = await store.write((tx) => tx.put({ kind: 'weight', day: '2026-03-01', at: now, body: { weight: 180 } }))
    expect(made).toMatchObject({ n: FIRST_NUMBER, kind: 'weight', edited_at: now, deleted_at: null })
    expect(made.uid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    now = '2026-03-02T10:00:00.000Z'
    await store.write((tx) => tx.put({ kind: 'weight', uid: made.uid, day: '2026-03-02', at: now, body: { weight: 181 } }))
    const read = await store.read((tx) => tx.byNumber('weight', made.n))
    expect(read).toEqual({ ...made, day: '2026-03-02', at: now, edited_at: now, body: { weight: 181 } })
    expect(await store.read((tx) => tx.get(made.uid))).toEqual(read)
    expect(await store.read((tx) => tx.byNumber('food', made.n))).toBeNull()
  })

  it('will not turn one kind of document into another', async () => {
    const store = fresh()
    const made = await store.write((tx) => tx.put({ kind: 'weight', body: {} }))
    await expect(store.write((tx) => tx.put({ kind: 'food', uid: made.uid, body: {} }))).rejects.toThrow('is a weight')
  })

  it('lists by kind, day range and instant, oldest first', async () => {
    const store = fresh()
    await store.write(async (tx) => {
      for (const day of ['2026-01-03', '2026-01-01', '2026-01-02', '2026-01-04']) {
        await tx.put({ kind: 'food', day, at: `${day}T12:00:00.000Z`, body: day })
      }
      await tx.put({ kind: 'weight', day: '2026-01-02', body: 'weight' })
    })
    const bodies = (q?: ListQuery) =>
      store.read(async (tx) => (await tx.list<string>('food', q)).map((d) => d.body))
    expect(await bodies()).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'])
    expect(await bodies({ from: '2026-01-02', to: '2026-01-03' })).toEqual(['2026-01-02', '2026-01-03'])
    expect(await bodies({ since: '2026-01-02T12:00:00.000Z', until: '2026-01-04T12:00:00.000Z' })).toEqual(['2026-01-02', '2026-01-03'])
  })

  it('a delete empties the body and keeps the mark', async () => {
    const path = temp('a.db')
    const store = new Store(nodeSource(path))
    const made = await store.write((tx) => tx.put({ kind: 'food', day: '2026-01-01', body: { name: 'a secret lunch' } }))
    expect(await store.write((tx) => tx.delete(made.uid))).toBe(true)
    expect(await store.write((tx) => tx.delete(made.uid))).toBe(false)
    expect(await store.read((tx) => tx.get(made.uid))).toBeNull()
    expect(await store.read((tx) => tx.byNumber('food', made.n))).toBeNull()
    expect(await store.read((tx) => tx.list('food'))).toEqual([])
    const [gone] = await store.read((tx) => tx.list('food', { deleted: true }))
    expect(gone).toMatchObject({ uid: made.uid, n: made.n, body: null })
    expect(gone.deleted_at).not.toBeNull()
    expect(await store.read((tx) => tx.get(made.uid, { deleted: true }))).toEqual(gone)
  })

  it('never gives a number twice: after a delete, after a reopen, inside a document', async () => {
    const path = temp('a.db')
    const store = new Store(nodeSource(path))
    const first = await store.write(async (tx) => {
      const inside = [tx.nextNumber(), tx.nextNumber()]
      return { inside, doc: await tx.put({ kind: 'program', body: { days: inside } }) }
    })
    expect([...first.inside, first.doc.n]).toEqual([FIRST_NUMBER, FIRST_NUMBER + 1, FIRST_NUMBER + 2])
    await store.write((tx) => tx.delete(first.doc.uid))
    await store.close()
    const again = new Store(nodeSource(path))
    expect((await again.write((tx) => tx.put({ kind: 'program', body: {} }))).n).toBe(FIRST_NUMBER + 3)
    // A number taken without a document is kept too.
    await again.write(async (tx) => { tx.nextNumber() })
    expect(await again.write(async (tx) => tx.nextNumber())).toBe(FIRST_NUMBER + 5)
  })

  it('does one job at a time: writes that overlap do not mix', async () => {
    const store = fresh()
    const made = await Promise.all(Array.from({ length: 20 }, (_, i) => store.write((tx) => tx.put({ kind: 'food', body: i }))))
    expect(new Set(made.map((d) => d.n)).size).toBe(20)
  })
})

describe('a save that does not finish', () => {
  const big = 'x'.repeat(200_000)
  const state = (store: Store) => store.read(async (tx) => (await tx.list<{ v: string }>('workout')).map((d) => d.body.v))

  it('leaves nothing when it fails part way', async () => {
    const store = fresh()
    await store.write((tx) => tx.put({ kind: 'workout', uid: 'a', body: { v: 'old' } }))
    await expect(store.write(async (tx) => {
      await tx.put({ kind: 'workout', uid: 'a', body: { v: 'new' } })
      await tx.put({ kind: 'workout', uid: 'b', body: { v: 'half' } })
      await tx.delete('a')
      throw new Error('out of space')
    })).rejects.toThrow('out of space')
    expect(await state(store)).toEqual(['old'])
    // The numbers of the failed save were not kept, and the store goes on.
    expect((await store.write((tx) => tx.put({ kind: 'workout', body: { v: 'next' } }))).n).toBe(FIRST_NUMBER + 1)
  })

  it('leaves the old state whole when the app is killed during it', async () => {
    const path = temp('a.db')
    const { source, held } = watched(path)
    const store = new Store(source)
    await store.write(async (tx) => {
      await tx.put({ kind: 'workout', uid: 'a', body: { v: 'old' } })
    })
    // A tiny cache makes SQLite write into the file before the commit, as a large save would.
    await store.read(async () => held.db!.run('PRAGMA cache_size = 1'))
    const killed = temp('killed.db')
    const before = readFileSync(path)
    await store.write(async (tx) => {
      await tx.put({ kind: 'workout', uid: 'a', body: { v: big } })
      for (let i = 0; i < 20; i++) await tx.put({ kind: 'workout', body: { v: big } })
      // What is on the disk at this moment is what a killed app leaves behind.
      expect(existsSync(`${path}-journal`)).toBe(true)
      expect(readFileSync(path).equals(before)).toBe(false)
      copyFileSync(path, killed)
      copyFileSync(`${path}-journal`, `${killed}-journal`)
    })
    expect(await state(new Store(nodeSource(killed)))).toEqual(['old'])
  })
})

it('lists 5,000 documents by day range in reasonable time', async () => {
  const store = fresh()
  const day = (i: number) => new Date(Date.UTC(2023, 0, 1 + Math.floor(i / 5))).toISOString().slice(0, 10)
  let started = performance.now()
  await store.write(async (tx) => {
    for (let i = 0; i < 5000; i++) await tx.put({ kind: 'food', day: day(i), at: `${day(i)}T12:00:00.000Z`, body: { name: `Meal ${i}`, calories: 500, protein: 30 } })
  })
  const written = performance.now() - started
  started = performance.now()
  const all = await store.read((tx) => tx.list('food', { from: day(0), to: day(4999) }))
  const listed = performance.now() - started
  started = performance.now()
  const month = await store.read((tx) => tx.list('food', { from: '2024-03-01', to: '2024-03-31' }))
  const one = performance.now() - started
  process.stdout.write(`5,000 documents: written in ${written.toFixed(0)} ms, all listed in ${listed.toFixed(0)} ms, ${month.length} of one month in ${one.toFixed(1)} ms\n`)
  expect(all).toHaveLength(5000)
  expect(month).toHaveLength(155)
  expect(listed).toBeLessThan(2000)
}, 60_000)
