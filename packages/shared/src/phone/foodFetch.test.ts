import { createFoodFetch, PRODUCTS_PER_MINUTE, SEARCHES_PER_MINUTE, TIMEOUT_MS, type FetchLike, type Kept } from './foodFetch'

const START = Date.parse('2026-03-01T12:00:00Z')
const PRODUCT = { code: '40000000', product_name: 'Made Up Bar', nutriments: { 'energy-kcal_100g': 200 } }
const hits = (...names: string[]) => JSON.stringify({ hits: names.map((product_name) => ({ product_name })) })
const found = (product: object = PRODUCT) => JSON.stringify({ status: 'success', product })

type Reply = { status?: number; body?: string } | 'fail' | 'never'

function setup(reply: (url: string, n: number) => Reply = (url) => ({ body: url.includes('/search') ? hits('A') : found() })) {
  const clock = { now: START }
  const calls: { url: string; init: Parameters<FetchLike>[1] }[] = []
  const rows = new Map<string, { body: string; at: string }>()
  const kept: Kept = {
    get: async (key) => rows.get(key),
    put: async (key, body, at) => { rows.set(key, { body, at }) },
  }
  // Heeds no signal: a call must settle all the same.
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init })
    const r = reply(url, calls.length)
    if (r === 'fail') return Promise.reject(new Error('offline'))
    if (r === 'never') return new Promise(() => {})
    return Promise.resolve({ status: r.status ?? 200, text: async () => r.body ?? '' })
  }
  const food = createFoodFetch({ fetch, now: () => clock.now, version: '1.2.3', kept })
  return { food, calls, clock, rows, kept }
}

const code = (p: Promise<unknown>) => p.then(() => 'answered', (e) => `${e.response.status} ${e.response.data.code}`)
const flush = () => jest.advanceTimersByTimeAsync(0)

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

it('sends what was typed, the app and its version, and nothing about anyone', async () => {
  const { food, calls } = setup()
  await food.search('oat bar', 'en')
  await food.barcode('40000000', 'en')
  for (const { url, init } of calls) {
    expect(init.headers).toEqual({ 'User-Agent': 'Lyftr/1.2.3 (https://github.com/Cawlumm/lyftr; nutrition-tracker)' })
    expect(init.credentials).toBe('omit')
    expect(url).toMatch(/^https:\/\/(search|world)\.openfoodfacts\.org\//)
  }
  expect(calls[0].url).toContain('?q=oat+bar&')
  expect(calls[1].url).toBe('https://world.openfoodfacts.org/api/v3/product/40000000.json')
})

it('asks one at a time', async () => {
  let answer!: (r: { status: number; text(): Promise<string> }) => void
  const asked: string[] = []
  const food = createFoodFetch({
    fetch: (url) => { asked.push(url); return new Promise((resolve) => { answer = resolve }) },
    now: () => START, version: '1', kept: { get: async () => null, put: async () => {} },
  })
  const first = food.search('one', 'en')
  const second = food.search('two', 'en')
  await flush()
  expect(asked).toHaveLength(1)
  answer({ status: 200, text: async () => hits('A') })
  await first
  await flush()
  expect(asked).toHaveLength(2)
  answer({ status: 200, text: async () => hits('B') })
  await expect(second).resolves.toMatchObject([{ name: 'B' }])
})

it.each([
  ['searches', SEARCHES_PER_MINUTE, 10, (f: ReturnType<typeof setup>['food'], i: number) => f.search(`q${i}`, 'en')],
  ['products', PRODUCTS_PER_MINUTE, 15, (f: ReturnType<typeof setup>['food'], i: number) => f.barcode(`4000000${100 + i}`, 'en')],
] as const)('holds %s to %i a minute', async (_kind, max, expected, ask) => {
  expect(max).toBe(expected)
  const { food, calls, clock } = setup()
  for (let i = 0; i < max; i++) {
    clock.now = START + i
    await ask(food, i)
  }
  clock.now = START + 59_999
  await expect(code(ask(food, max))).resolves.toBe('429 RATE_LIMITED')
  expect(calls).toHaveLength(max)
  clock.now = START + 60_000
  await expect(code(ask(food, max))).resolves.toBe('answered')
  // Only the first one has left the minute.
  await expect(code(ask(food, max + 1))).resolves.toBe('429 RATE_LIMITED')
})

it('counts searches and products apart', async () => {
  const { food } = setup()
  for (let i = 0; i < SEARCHES_PER_MINUTE; i++) await food.search('a', 'en')
  await expect(code(food.barcode('40000000', 'en'))).resolves.toBe('answered')
})

it('gives up after 8 seconds, and tells the request to stop', async () => {
  const { food, calls } = setup(() => 'never')
  let got = ''
  void code(food.search('a', 'en')).then((c) => { got = c })
  await jest.advanceTimersByTimeAsync(TIMEOUT_MS - 1)
  expect(got).toBe('')
  expect(calls[0].init.signal.aborted).toBe(false)
  await jest.advanceTimersByTimeAsync(1)
  expect(got).toBe('503 FOOD_DATABASE_TIMEOUT')
  expect(calls[0].init.signal.aborted).toBe(true)
  expect(TIMEOUT_MS).toBe(8000)
})

it('settles a call whose answer never finishes reading', async () => {
  const food = createFoodFetch({
    fetch: async () => ({ status: 200, text: () => new Promise<string>(() => {}) }),
    now: () => START, version: '1', kept: { get: async () => null, put: async () => {} },
  })
  const got = code(food.barcode('40000000', 'en'))
  await jest.advanceTimersByTimeAsync(TIMEOUT_MS)
  await expect(got).resolves.toBe('503 FOOD_DATABASE_TIMEOUT')
})

it('never sends a try whose time ran out while it waited, and goes on with the next', async () => {
  const { food, calls } = setup((url) => (url.includes('q=slow') ? 'never' : { body: url.includes('q=two') ? hits() : hits('A') }))
  // The second try of the first call waits behind the slow one, and runs out of time there.
  const first = food.search('two words', 'en')
  const slow = code(food.search('slow', 'en'))
  await jest.advanceTimersByTimeAsync(TIMEOUT_MS)
  await expect(first).resolves.toEqual([])
  await expect(slow).resolves.toBe('503 FOOD_DATABASE_TIMEOUT')
  await expect(code(food.search('next', 'en'))).resolves.toBe('answered')
  expect(calls.map((c) => c.url.match(/q=([\w+]+)/)![1])).toEqual(['two+words', 'slow', 'next'])
  // The try that was never sent took no room from the minute.
  for (let i = calls.length; i < SEARCHES_PER_MINUTE; i++) await expect(code(food.search('a', 'en'))).resolves.toBe('answered')
})

it.each([
  ['fail', '503 FOOD_DATABASE_UNREACHABLE'],
  [{ status: 429 }, '429 RATE_LIMITED'],
  [{ status: 500 }, '503 FOOD_SEARCH_UNAVAILABLE'],
  [{ body: 'no' }, '500 INTERNAL_ERROR'],
] as const)('a search answered with %j settles as %s', async (reply, expected) => {
  const { food } = setup(() => reply)
  await expect(code(food.search('a', 'en'))).resolves.toBe(expected)
  await expect(code(food.search('b', 'en'))).resolves.toBe(expected)
})

it('refuses an empty search and a wrong barcode without asking', async () => {
  const { food, calls } = setup()
  await expect(code(food.search('', 'en'))).resolves.toBe('400 SEARCH_TERM_REQUIRED')
  await expect(code(food.barcode('12a', 'en'))).resolves.toBe('400 INVALID_BARCODE')
  expect(calls).toHaveLength(0)
})

describe('nothing found', () => {
  const queries = (calls: { url: string }[]) => calls.map((c) => decodeURIComponent(c.url.match(/q=([^&]*)/)![1].replace(/\+/g, ' ')))

  it('asks once more without the last word', async () => {
    const { food, calls } = setup((_url, n) => ({ body: n === 1 ? hits() : hits('Crema') }))
    await expect(food.search(' crema de pollo hacendado ', 'es')).resolves.toMatchObject([{ name: 'Crema' }])
    expect(queries(calls)).toEqual([' crema de pollo hacendado ', 'crema de pollo'])
  })

  it('asks no third time, and not at all for one word', async () => {
    const { food, calls } = setup(() => ({ body: hits() }))
    await expect(food.search('two words', 'en')).resolves.toEqual([])
    await expect(food.search('word', 'en')).resolves.toEqual([])
    expect(queries(calls)).toEqual(['two words', 'two', 'word'])
  })

  it('counts the second try, and answers nothing when there is no room or time for it', async () => {
    const full = setup(() => ({ body: hits() }))
    for (let i = 0; i < SEARCHES_PER_MINUTE - 1; i++) await full.food.search('a', 'en')
    await expect(full.food.search('two words', 'en')).resolves.toEqual([])
    expect(full.calls).toHaveLength(SEARCHES_PER_MINUTE)

    const slow = setup((_url, n) => (n === 1 ? { body: hits() } : 'never'))
    const got = slow.food.search('two words', 'en')
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS)
    await expect(got).resolves.toEqual([])
  })
})

describe('a product read before', () => {
  it('is answered without asking, in the language asked for', async () => {
    let online = true
    const { food, calls, clock } = setup(() => (online
      ? { body: found({ ...PRODUCT, product_name_es: 'Barra' }) } : 'fail'))
    await expect(food.barcode('40000000', 'en')).resolves.toMatchObject({ name: 'Made Up Bar' })
    await flush()
    online = false
    clock.now += 29 * 86_400_000
    await expect(food.barcode('40000000', 'es')).resolves.toMatchObject({ name: 'Barra', calories: 200 })
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['fail'], ['never'], [{ status: 500 }], [{ status: 404, body: '{"status":"failure"}' }],
  ] as const)('is asked for again after a month, and still serves when that gets %j', async (reply) => {
    const { food, calls, clock } = setup((_url, n) => (n === 1 ? { body: found() } : reply))
    await food.barcode('40000000', 'en')
    await flush()
    clock.now += 30 * 86_400_000
    const got = food.barcode('40000000', 'en')
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS)
    await expect(got).resolves.toMatchObject({ name: 'Made Up Bar' })
    expect(calls).toHaveLength(2)
  })

  it('takes the newer answer and keeps it', async () => {
    const { food, clock, rows } = setup((_url, n) => ({ body: found({ ...PRODUCT, product_name: `Bar ${n}` }) }))
    await food.barcode('40000000', 'en')
    await flush()
    clock.now += 31 * 86_400_000
    await expect(food.barcode('40000000', 'en')).resolves.toMatchObject({ name: 'Bar 2' })
    await flush()
    expect(rows.get('product:40000000')).toMatchObject({ at: new Date(clock.now).toISOString() })
    expect(rows.get('product:40000000')!.body).toContain('Bar 2')
  })

  it('is not one without figures, and a product not found is not kept', async () => {
    const none = setup(() => ({ body: found({ product_name: 'Empty' }) }))
    await expect(none.food.barcode('40000000', 'en')).resolves.toMatchObject({ no_numbers: true })
    const missing = setup(() => ({ status: 404, body: '{"status":"failure"}' }))
    await expect(code(missing.food.barcode('40000000', 'en'))).resolves.toBe('404 PRODUCT_NOT_FOUND')
    await flush()
    expect(none.rows.size + missing.rows.size).toBe(0)
  })

  it('never fails a lookup when the table does', async () => {
    const broken: Kept[] = [
      { get: async () => { throw new Error('disk') }, put: async () => { throw new Error('disk') } },
      { get: async () => ({ body: 'rubbish', at: 'never' }), put: () => new Promise(() => {}) },
      { get: async () => null, put: () => { throw new Error('now') } },
    ]
    for (const kept of broken) {
      const food = createFoodFetch({ fetch: async () => ({ status: 200, text: async () => found() }), now: () => START, version: '1', kept })
      await expect(food.barcode('40000000', 'en')).resolves.toMatchObject({ name: 'Made Up Bar' })
      await flush()
    }
  })

  it('settles when the table never answers', async () => {
    const food = createFoodFetch({
      fetch: async () => ({ status: 200, text: async () => found() }), now: () => START, version: '1',
      kept: { get: () => new Promise(() => {}), put: async () => {} },
    })
    const got = code(food.barcode('40000000', 'en'))
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS)
    await expect(got).resolves.toBe('503 FOOD_DATABASE_TIMEOUT')
  })
})
