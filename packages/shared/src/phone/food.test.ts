import type { Backend } from '../backend'
import type { FoodLog } from '../types'
import { i18n } from '../i18n'
import { createPhone, type PhoneOptions } from './client'
import type { SqlSource } from './driver'
import { KEPT_MAX } from './foodFetch'
import { Store } from './store'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

// Food through the phone's backend, on real SQLite. The rules themselves are answered by the cases
// (cases/food*.json); here it is what is kept, and what the outside database is asked.

const temp = tempDir()
const NOW = '2026-03-04T05:06:07.000Z'

const product = (code: string, nutriments: object, more: object = {}) =>
  JSON.stringify({ status: 'success', product: { code, product_name: `Food ${code}`, nutriments, ...more } })

/** A made-up outside database that can be switched off. */
const outside = () => {
  const asked: string[] = []
  const net: { asked: string[]; online: boolean; body: (url: string) => string; fetch: NonNullable<PhoneOptions['fetch']> } = {
    asked,
    online: true,
    body: (url: string) => product(url.match(/product\/(\d+)/)?.[1] ?? '', { 'energy-kcal_100g': 250, proteins_100g: 8 }),
    fetch: async (url) => {
      asked.push(url)
      if (!net.online) throw new Error('offline')
      const body = net.body(url)
      return { status: 200, text: async () => body }
    },
  }
  return net
}

const started = async (more: Partial<PhoneOptions> = {}, path = temp('food.db')) => {
  const net = outside()
  let at = Date.parse(NOW)
  const phone = createPhone({
    source: nodeSource(path), catalogue: () => catalogue, version: '9.9.9', now: () => new Date(at), fetch: net.fetch, ...more,
  })
  await phone.start()
  return { phone, net, path, api: phone.backend({ onHistoryChanged: () => {} }), later: (ms: number) => { at += ms } }
}

const refused = async (p: Promise<unknown>) => {
  const err = await p.then(() => { throw new Error('answered') }, (e) => e)
  return { status: err.response?.status, code: err.response?.data.code }
}

const oats = (over: object = {}) => ({
  name: 'Oats', meal: 'breakfast' as const, calories: 150.5, protein: 5.5, carbs: 27, fat: 3,
  logged_at: '2026-03-04T08:00:00Z', logged_on: '2026-03-04', tz_offset_minutes: 0, ...over,
})

const names = (list: FoodLog[] | { name: string }[]) => list.map((f) => f.name)

describe('the diary', () => {
  it('keeps what was written, answers the day, edits and takes it away', async () => {
    const { api, path } = await started()
    const made = await api.foodAPI.log(oats())
    expect(made).toMatchObject({ name: 'Oats', calories: 150.5, user_id: 1, logged_on: '2026-03-04' })
    expect(made).not.toHaveProperty('tz_offset_minutes')
    expect(await api.foodAPI.get(made.id)).toEqual(made)
    expect(await api.foodAPI.stats('2026-03-04')).toMatchObject({ total_calories: 150.5, total_protein: 5.5, workout_count: 0 })
    const changed = await api.foodAPI.update(made.id, oats({ calories: 301 }))
    expect(changed.id).toBe(made.id)
    // The next launch reads it from the file.
    const again = (await started({}, path)).api
    expect((await again.foodAPI.list('2026-03-04')).map((f) => f.calories)).toEqual([301])
    await again.foodAPI.delete(made.id)
    expect(await again.foodAPI.list('2026-03-04')).toEqual([])
    expect(await again.foodAPI.history()).toEqual([])
    expect(await refused(again.foodAPI.get(made.id))).toEqual({ status: 404, code: 'ENTRY_NOT_FOUND' })
    expect(await refused(again.foodAPI.delete(made.id))).toEqual({ status: 404, code: 'ENTRY_NOT_FOUND' })
  })

  it('a replay writes once, and what was deleted stays gone', async () => {
    const { api } = await started()
    const entry = oats({ client_id: '11111111-1111-4111-8111-111111111111' })
    const first = await api.foodAPI.log(entry)
    expect(await api.foodAPI.log(entry)).toEqual(first)
    expect(await api.foodAPI.list('2026-03-04')).toHaveLength(1)
    await api.foodAPI.delete(first.id)
    expect(await refused(api.foodAPI.log(entry))).toEqual({ status: 410, code: 'ENTRY_DELETED' })
    expect(await api.foodAPI.list('2026-03-04')).toEqual([])
  })

  it('refuses what the server refuses, and writes nothing', async () => {
    const { api } = await started()
    expect(await refused(api.foodAPI.log(oats({ logged_at: '2026-03-04T08:00:00' })))).toEqual({ status: 400, code: 'BODY_UNREADABLE' })
    expect(await refused(api.foodAPI.log(oats({ calories: -1 })))).toEqual({ status: 422, code: 'VALIDATION_FAILED' })
    expect(await refused(api.foodAPI.list('2026-02-30'))).toEqual({ status: 400, code: 'INVALID_DATE' })
    expect(await api.foodAPI.history()).toEqual([])
  })

  // What the app stamps at 23:30 in each zone (stamp.ts): the day and the offset of that place.
  it.each([
    ['east, where UTC is still the day before', '2026-03-04T13:30:00+14:00', '2026-03-04T23:30:00+14:00', 840, '2026-03-04'],
    ['west, where UTC is already the next day', '2026-03-05T07:30:00Z', '2026-03-04T23:30:00-08:00', -480, '2026-03-04'],
  ])('a food at 23:30 stays on its day: %s', async (_where, _utc, logged_at, tz_offset_minutes, day) => {
    const { api } = await started()
    await api.foodAPI.log(oats({ logged_at, logged_on: day, tz_offset_minutes }))
    expect(names(await api.foodAPI.list(day))).toEqual(['Oats'])
    expect(await api.foodAPI.list('2026-03-05')).toEqual([])
    expect((await api.foodAPI.history()).map((p) => p.date)).toEqual([day])
  })

  it('usual food, own food and favourites', async () => {
    const { api } = await started()
    for (const day of ['2026-03-02', '2026-03-03']) {
      await api.foodAPI.log(oats({ own: true, logged_on: day, logged_at: `${day}T08:00:00Z` }))
    }
    const usual = await api.foodAPI.usual('2026-03-04', 8)
    expect(names(usual.usual)).toEqual(['Oats'])
    expect(names(usual.yesterday)).toEqual(['Oats'])
    expect(usual.own).toHaveLength(1)
    await api.foodAPI.deleteOwn(usual.own[0].id)
    expect((await api.foodAPI.usual('2026-03-04', 8)).own).toEqual([])
    expect(await refused(api.foodAPI.deleteOwn(usual.own[0].id))).toEqual({ status: 404, code: 'SAVED_FOOD_NOT_FOUND' })

    const saved = await api.savedFoodsAPI.create({ name: ' Oats ', calories: 150 })
    expect(await api.savedFoodsAPI.create({ name: 'Oats', calories: 999 })).toEqual(saved)
    expect(await api.savedFoodsAPI.list()).toEqual([saved])
    await api.savedFoodsAPI.delete(saved.id)
    expect(await api.savedFoodsAPI.list()).toEqual([])
    expect(await refused(api.savedFoodsAPI.delete(saved.id))).toEqual({ status: 404, code: 'SAVED_FOOD_NOT_FOUND' })
  })

  it('counts the workouts of the day', async () => {
    const { api } = await started()
    await api.workoutAPI.create({ name: 'A', duration: 60, started_at: '2026-03-04T08:00:00Z', tz_offset_minutes: 0, exercises: [] })
    expect((await api.foodAPI.stats('2026-03-04')).workout_count).toBe(1)
  })
})

// A statement that fails halfway, as a full disk or a kill would.
const failingAt = (source: SqlSource, match: RegExp, armed: { on: boolean }): SqlSource => ({
  ...source,
  open: async () => {
    const db = await source.open()
    return {
      ...db,
      run: async (sql, params) => {
        if (armed.on && match.test(sql) && params?.includes('own_food')) throw new Error('disk full')
        return db.run(sql, params)
      },
    }
  },
})

it('an entry and its own food are kept together or not at all', async () => {
  const path = temp('food.db')
  const armed = { on: false }
  const { api } = await started({ source: failingAt(nodeSource(path), /INSERT INTO docs/, armed) }, path)
  armed.on = true
  expect(await refused(api.foodAPI.log(oats({ own: true })))).toEqual({ status: 500, code: 'INTERNAL_ERROR' })
  armed.on = false
  expect(await api.foodAPI.list('2026-03-04')).toEqual([])
  expect((await api.foodAPI.usual('2026-03-04', 8)).own).toEqual([])
})

describe('the outside database', () => {
  it('a code looked up once is answered without a network, in a new run too', async () => {
    const { api, net, path } = await started()
    const first = await api.foodAPI.barcode('40000001')
    expect(first).toMatchObject({ name: 'Food 40000001', calories: 250, source: 'off' })
    // Waits for the write behind the answer.
    await api.userAPI.me()
    net.online = false
    expect(await api.foodAPI.barcode('40000001')).toEqual(first)
    const next = await started({}, path)
    next.net.online = false
    expect(await next.api.foodAPI.barcode('40000001')).toEqual(first)
    expect(next.net.asked).toEqual([])
    expect(await refused(next.api.foodAPI.barcode('40000002'))).toEqual({ status: 503, code: 'FOOD_DATABASE_UNREACHABLE' })
    expect(await refused(next.api.foodAPI.search('oats'))).toEqual({ status: 503, code: 'FOOD_DATABASE_UNREACHABLE' })
  })

  it('reads a product that has only kilojoules', async () => {
    const { api, net } = await started()
    net.body = () => product('40000003', { 'energy-kj_100g': 1046 })
    expect((await api.foodAPI.barcode('40000003')).calories).toBe(250)
  })

  it('holds its limit across calls, and opens again after a minute', async () => {
    const { phone, api, net, later } = await started()
    for (let i = 0; i < 15; i++) await api.foodAPI.barcode(String(50000000 + i))
    // A screen that asks for the backend again gets the same count.
    const other: Backend = phone.backend({ onHistoryChanged: () => {} })
    expect(await refused(other.foodAPI.barcode('50000099'))).toEqual({ status: 429, code: 'RATE_LIMITED' })
    expect(net.asked).toHaveLength(15)
    later(60_000)
    expect((await api.foodAPI.barcode('50000099')).name).toBe('Food 50000099')
  })

  it('keeps no product once the person is gone', async () => {
    const { phone, api, path } = await started()
    await phone.erase()
    await api.foodAPI.barcode('40000004')
    await new Promise((r) => setTimeout(r, 20))
    expect(await phone.find()).toBeNull()
    await phone.start()
    const store = new Store(nodeSource(path))
    expect(await store.read((tx) => tx.kept('product:40000004'))).toBeNull()
    await store.close()
  })

  it('keeps the newest products only', async () => {
    const path = temp('food.db')
    const store = new Store(nodeSource(path))
    await store.write(async (tx) => {
      for (let i = 0; i < KEPT_MAX + 2; i++) await tx.keep(`product:${i}`, '{}', new Date(i * 1000).toISOString())
      await tx.keep('product:0', '{}', new Date((KEPT_MAX + 5) * 1000).toISOString())
      await tx.prune(KEPT_MAX)
    })
    const there = (i: number) => store.read(async (tx) => !!(await tx.kept(`product:${i}`)))
    // Read again, so it counts as new; the two oldest of the others are gone.
    expect([await there(0), await there(1), await there(2), await there(3), await there(KEPT_MAX + 1)]).toEqual([true, false, false, true, true])
    await store.close()
  })
})

// NOW is 5 March in UTC and 4 March in New York, the zone of these tests.
it('a call that names no day or hour is read in the zone of the phone', async () => {
  const { api, later } = await started()
  later(Date.parse('2026-03-05T02:00:00Z') - Date.parse(NOW))
  await api.foodAPI.log(oats({ logged_at: '2026-03-04T21:00:00-05:00', tz_offset_minutes: -300 }))
  expect(names(await api.foodAPI.list())).toEqual(['Oats'])
  expect((await api.foodAPI.stats()).total_calories).toBe(150.5)
  expect(await api.foodAPI.usual()).toMatchObject({ date: '2026-03-04', hour: 21 })
})

it('history goes back as far as asked, usual food six weeks', async () => {
  const { api } = await started()
  await api.foodAPI.log(oats({ logged_on: '2026-01-30', logged_at: '2026-01-30T08:00:00Z' }))
  expect((await api.foodAPI.history(90)).map((p) => p.date)).toEqual(['2026-01-30'])
  expect(names((await api.foodAPI.usual('2026-03-04', 8)).usual)).toEqual(['Oats'])
})

it('an edit marked as own food brings that food up to date, without a second one', async () => {
  const { api } = await started()
  const made = await api.foodAPI.log(oats({ own: true }))
  await api.foodAPI.update(made.id, oats({ own: true, calories: 200 }))
  expect((await api.foodAPI.usual('2026-03-04', 8)).own.map((f) => f.calories)).toEqual([200])
})

it('asks in the app’s language, for as many as the call says', async () => {
  const { api, net } = await started()
  net.body = () => product('40000005', { 'energy-kcal_100g': 100 }, { product_name_es: 'Avena' })
  await i18n.changeLanguage('es')
  try {
    expect((await api.foodAPI.barcode('40000005')).name).toBe('Avena')
    net.body = () => JSON.stringify({ hits: [] })
    await api.foodAPI.search('avena', 5)
    expect(net.asked[net.asked.length - 1]).toContain('page_size=5&')
  } finally {
    await i18n.changeLanguage('en')
  }
})

it('a lookup drops the oldest product once there are too many', async () => {
  const { api, path } = await started()
  const store = new Store(nodeSource(path))
  await store.write(async (tx) => {
    for (let i = 0; i < KEPT_MAX; i++) await tx.keep(`product:${i}`, '{}', new Date(i * 1000).toISOString())
  })
  await api.foodAPI.barcode('40000006')
  // Waits for the writes behind the answer.
  await new Promise((r) => setTimeout(r, 20))
  await api.userAPI.me()
  expect(await store.read(async (tx) => [await tx.kept('product:0'), await tx.kept('product:1')])).toEqual([null, expect.anything()])
  await store.close()
})
