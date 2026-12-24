import { createServerStore, needsOwnServerUrl, ownServerUrl } from './server'
import { createMemoryStorage } from '../testing/memoryStorage'
import { STORAGE_KEYS } from '../storage'

const CLOUD = 'https://cloud.example.com'
const OWN = 'http://192.168.1.10:3000'

describe('server store', () => {
  it("nothing stored resolves to the cloud when one is given and to '' when not", async () => {
    const withCloud = createServerStore(createMemoryStorage(), { defaultServerUrl: CLOUD })
    await withCloud.getState().hydrate()
    expect(withCloud.getState().serverUrl).toBe(CLOUD)
    expect(withCloud.getState().choice).toBe('cloud')
    expect(withCloud.getState().cloudOffered).toBe(true)

    const without = createServerStore(createMemoryStorage())
    await without.getState().hydrate()
    expect(without.getState().serverUrl).toBe('')
    expect(without.getState().choice).toBe('self')
    expect(without.getState().cloudOffered).toBe(false)
  })

  it('a stored URL is never replaced', async () => {
    const storage = createMemoryStorage({ [STORAGE_KEYS.serverUrl]: OWN })
    const store = createServerStore(storage, { defaultServerUrl: CLOUD })
    await store.getState().hydrate()
    expect(store.getState().serverUrl).toBe(OWN)
    expect(store.getState().choice).toBe('self')
    expect(ownServerUrl(store.getState())).toBe(OWN)
    expect(needsOwnServerUrl(store.getState())).toBe(false)
    expect(storage.dump()[STORAGE_KEYS.serverUrl]).toBe(OWN)
  })

  it('clearing returns to the default', async () => {
    const storage = createMemoryStorage()
    const store = createServerStore(storage, { defaultServerUrl: CLOUD })
    await store.getState().setServerUrl(OWN)
    expect(store.getState().serverUrl).toBe(OWN)
    await store.getState().setServerUrl('')
    expect(store.getState().serverUrl).toBe(CLOUD)
    expect(store.getState().choice).toBe('self')
    expect(storage.dump()[STORAGE_KEYS.serverUrl]).toBeUndefined()
    await store.getState().setServerUrl('not a url')
    expect(store.getState().serverUrl).toBe(CLOUD)
  })

  it('a stored value the client would not use is not shown as the user\'s server', async () => {
    const garbage = createServerStore(createMemoryStorage({ [STORAGE_KEYS.serverUrl]: 'garbage' }), { defaultServerUrl: CLOUD })
    await garbage.getState().hydrate()
    expect(garbage.getState().choice).toBe('cloud')
    expect(garbage.getState().serverUrl).toBe(CLOUD)

    const slash = createServerStore(createMemoryStorage({ [STORAGE_KEYS.serverUrl]: `${CLOUD}/` }), { defaultServerUrl: CLOUD })
    await slash.getState().hydrate()
    expect(slash.getState().choice).toBe('cloud')
    expect(slash.getState().serverUrl).toBe(CLOUD)
  })

  it('with no default a stored value is taken as it is', async () => {
    const store = createServerStore(createMemoryStorage({ [STORAGE_KEYS.serverUrl]: 'garbage' }))
    await store.getState().hydrate()
    expect(store.getState().serverUrl).toBe('garbage')
    expect(store.getState().choice).toBe('self')
  })

  it('choosing Self-hosted stores nothing and needs a URL', async () => {
    const storage = createMemoryStorage()
    const store = createServerStore(storage, { defaultServerUrl: CLOUD })
    await store.getState().hydrate()
    store.getState().chooseSelfHosted()
    expect(store.getState().choice).toBe('self')
    expect(store.getState().serverUrl).toBe(CLOUD)
    expect(needsOwnServerUrl(store.getState())).toBe(true)
    expect(ownServerUrl(store.getState())).toBe('')
    expect(storage.dump()).toEqual({})
  })

  it('choosing Cloud forgets the stored URL but remembers it for this run', async () => {
    const storage = createMemoryStorage()
    const store = createServerStore(storage, { defaultServerUrl: CLOUD })
    await store.getState().setServerUrl(OWN)
    await store.getState().chooseCloud()
    expect(store.getState().serverUrl).toBe(CLOUD)
    expect(store.getState().choice).toBe('cloud')
    expect(store.getState().lastOwnUrl).toBe(OWN)
    expect(storage.dump()[STORAGE_KEYS.serverUrl]).toBeUndefined()
  })

  it('typing the cloud address is choosing Cloud', async () => {
    const storage = createMemoryStorage()
    const store = createServerStore(storage, { defaultServerUrl: CLOUD })
    await store.getState().setServerUrl(OWN)
    await store.getState().setServerUrl(`${CLOUD}/`)
    expect(store.getState().choice).toBe('cloud')
    expect(store.getState().serverUrl).toBe(CLOUD)
    expect(storage.dump()[STORAGE_KEYS.serverUrl]).toBeUndefined()
  })

  it('with no default the store behaves as before', async () => {
    const storage = createMemoryStorage()
    const store = createServerStore(storage)
    await store.getState().hydrate()
    expect(store.getState().serverUrl).toBe('')
    await store.getState().chooseCloud()
    expect(store.getState().choice).toBe('self')
    await store.getState().setServerUrl(OWN)
    expect(store.getState().serverUrl).toBe(OWN)
    expect(ownServerUrl(store.getState())).toBe(OWN)
    expect(needsOwnServerUrl(store.getState())).toBe(false)
    await store.getState().setServerUrl('')
    expect(store.getState().serverUrl).toBe('')
    expect(storage.dump()).toEqual({})
  })
})

describe('server store on the demo', () => {
  const DEMO = 'https://demo.example.com'

  it('uses the demo without storing its address or showing it, and goes back on leaving', async () => {
    const storage = createMemoryStorage({ [STORAGE_KEYS.serverUrl]: OWN })
    const store = createServerStore(storage, { demoUrl: DEMO })
    await store.getState().hydrate()
    await store.getState().enterDemo()
    expect(store.getState().serverUrl).toBe(DEMO)
    expect(ownServerUrl(store.getState())).toBe(OWN)
    expect(storage.dump()[STORAGE_KEYS.serverUrl]).toBe(OWN)

    const restarted = createServerStore(storage, { demoUrl: DEMO })
    await restarted.getState().hydrate()
    expect(restarted.getState()).toMatchObject({ demo: true, serverUrl: DEMO, homeUrl: OWN })

    await restarted.getState().leaveDemo()
    expect(restarted.getState()).toMatchObject({ demo: false, serverUrl: OWN })
    expect(storage.dump()[STORAGE_KEYS.demo]).toBeUndefined()
  })

  it('choosing a server ends the demo', async () => {
    const storage = createMemoryStorage()
    const store = createServerStore(storage, { defaultServerUrl: CLOUD, demoUrl: DEMO })
    await store.getState().enterDemo()
    expect(needsOwnServerUrl(store.getState())).toBe(false)
    await store.getState().setServerUrl(OWN)
    expect(store.getState()).toMatchObject({ demo: false, serverUrl: OWN })
    expect(storage.dump()[STORAGE_KEYS.demo]).toBeUndefined()
  })

  it('has no demo without an address for one', async () => {
    const store = createServerStore(createMemoryStorage({ [STORAGE_KEYS.demo]: '1' }))
    await store.getState().hydrate()
    await store.getState().enterDemo()
    expect(store.getState()).toMatchObject({ demo: false, serverUrl: '' })
  })
})

// Each waits on storage, so one can be called before another is through.
describe('server store: the demo and the phone called over one another', () => {
  const DEMO = 'https://demo.example.com'
  const calls = ['enterDemo', 'leaveDemo', 'enterPhone', 'chooseSelfHosted'] as const
  const starts = ['server', 'demo', 'phone'] as const
  const cases = starts.flatMap((start) => [OWN, ''].flatMap((own) => calls.flatMap((first) => calls.map((second) => ({ start, own, first, second })))))

  it.each(cases)('from the $start (own "$own"): $first, then $second', async ({ start, own, first, second }) => {
    const storage = createMemoryStorage(own ? { [STORAGE_KEYS.serverUrl]: own } : {})
    const store = createServerStore(storage, { demoUrl: DEMO })
    await store.getState().hydrate()
    if (start === 'demo') await store.getState().enterDemo()
    if (start === 'phone') store.getState().enterPhone()
    const before = store.getState().serverUrl
    const seen: { serverUrl: string; homeUrl: string }[] = []
    store.subscribe((s) => seen.push(s))

    await Promise.all([store.getState()[first](), store.getState()[second]()])
    await new Promise((r) => setTimeout(r, 0))

    const s = store.getState()
    expect(!!storage.dump()[STORAGE_KEYS.demo]).toBe(s.demo)
    expect(s.demo && s.phone).toBe(false)
    expect(storage.dump()[STORAGE_KEYS.serverUrl] ?? '').toBe(own)
    expect(s.serverUrl).toBe(s.demo ? DEMO : s.phone ? 'phone' : own)
    expect(s.homeUrl).toBe(s.demo || s.phone ? own : '')
    for (const at of seen) {
      expect(at.homeUrl).not.toBe(DEMO)
      if (before !== '' && own !== '') expect(at.serverUrl).not.toBe('')
    }
  })

  it('leaving or choosing a server while the demo is being entered wins', async () => {
    for (const away of [(s: ReturnType<ReturnType<typeof createServerStore>['getState']>) => s.leaveDemo(), (s: ReturnType<ReturnType<typeof createServerStore>['getState']>) => s.setServerUrl(OWN)]) {
      const storage = createMemoryStorage()
      const store = createServerStore(storage, { demoUrl: DEMO })
      await Promise.all([store.getState().enterDemo(), away(store.getState())])
      expect(store.getState().demo).toBe(false)
      expect(storage.dump()[STORAGE_KEYS.demo]).toBeUndefined()
    }
  })
})
