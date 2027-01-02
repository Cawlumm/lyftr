import { createRestAlertStore, restAlertInForce, restAlertOfferAfter, restAlertOfferDue, type AlertPermission, type RestAlertOffer } from './restAlert'
import { createMemoryStorage } from '../testing/memoryStorage'

const due = (place: 'setup' | 'first_rest', offer: RestAlertOffer, permission: AlertPermission = 'undetermined', supported = true) =>
  restAlertOfferDue(place, { supported, permission, offer })

describe('the offers of the buzz at the end of a rest', () => {
  it('asks on the setup page once, and only while nothing has been offered', () => {
    expect(due('setup', 'none')).toBe(true)
    expect(due('setup', 'declined')).toBe(false)
    expect(due('setup', 'closed')).toBe(false)
  })

  it('asks once more at the first rest after "Not now", and never after that', () => {
    const afterSetup = restAlertOfferAfter('setup', 'not_now')
    expect(afterSetup).toBe('declined')
    expect(due('first_rest', afterSetup)).toBe(true)
    const afterRest = restAlertOfferAfter('first_rest', 'not_now')
    expect(afterRest).toBe('closed')
    expect(due('first_rest', afterRest)).toBe(false)
    expect(due('setup', afterRest)).toBe(false)
  })

  it('asks someone who set up before the page existed at their first rest', () => {
    expect(due('first_rest', 'none')).toBe(true)
  })

  it('makes no more offers after "Turn on", whatever the system was told', () => {
    expect(restAlertOfferAfter('setup', 'turn_on')).toBe('closed')
    expect(restAlertOfferAfter('first_rest', 'turn_on')).toBe('closed')
  })

  it('does not ask someone who has chosen Off', () => {
    for (const place of ['setup', 'first_rest'] as const) {
      expect(restAlertOfferDue(place, { supported: true, permission: 'undetermined', offer: 'none', mode: 'off' })).toBe(false)
      expect(restAlertOfferDue(place, { supported: true, permission: 'undetermined', offer: 'none', mode: 'vibrate' })).toBe(true)
    }
  })

  it('offers it to someone who never chose even where the permission is already there', () => {
    for (const place of ['setup', 'first_rest'] as const) expect(due(place, 'none', 'granted')).toBe(true)
  })

  it('never asks someone who chose and has the permission, after a no, nor where there is no alert', () => {
    for (const place of ['setup', 'first_rest'] as const) {
      expect(restAlertOfferDue(place, { supported: true, permission: 'granted', offer: 'none', chosen: true })).toBe(false)
      expect(due(place, 'none', 'denied')).toBe(false)
      expect(due(place, 'none', 'undetermined', false)).toBe(false)
    }
  })
})

describe('who has chosen the alert', () => {
  const hydrated = async (storage = createMemoryStorage(), used?: () => Promise<boolean>) => {
    const store = createRestAlertStore(storage, used)
    await store.getState().hydrate()
    return store
  }

  it('is nobody until they turn it on or pick one, and nothing alerts till then', async () => {
    const store = await hydrated()
    expect(restAlertInForce(store.getState())).toBe('off')
    await store.getState().setMode('vibrate')
    expect(restAlertInForce(store.getState())).toBe('vibrate')
  })

  it('is whoever used it before choices were kept, unchanged', async () => {
    const storage = createMemoryStorage()
    expect(restAlertInForce((await hydrated(storage, async () => true)).getState())).toBe('vibrate')
    expect(restAlertInForce((await hydrated(storage, async () => false)).getState())).toBe('vibrate')
  })

  it('is looked for once: a permission given later is not this choice', async () => {
    const storage = createMemoryStorage()
    await hydrated(storage, async () => false)
    expect(restAlertInForce((await hydrated(storage, async () => true)).getState())).toBe('off')
  })

  it('stays unknown when the phone will not say', async () => {
    expect((await hydrated(createMemoryStorage(), async () => { throw new Error('no') })).getState().modeKnown).toBe(false)
  })
})

describe('rest alert store', () => {
  it('starts on vibrate with no offer made, and keeps both through a restart', async () => {
    const storage = createMemoryStorage()
    const first = createRestAlertStore(storage)
    await first.getState().hydrate()
    expect(first.getState()).toMatchObject({ mode: 'vibrate', offer: 'none', modeKnown: true, offerKnown: true, isHydrated: true })
    await first.getState().setMode('off')
    await first.getState().setOffer('declined')
    const second = createRestAlertStore(storage)
    expect(second.getState().isHydrated).toBe(false)
    await second.getState().hydrate()
    expect(second.getState()).toMatchObject({ mode: 'off', offer: 'declined' })
  })

  it('reads a value it does not know as nothing chosen', async () => {
    const store = createRestAlertStore(createMemoryStorage({ lyftr_rest_alert: 'loud', lyftr_rest_alert_offer: 'maybe' }))
    await store.getState().hydrate()
    expect(store.getState()).toMatchObject({ mode: 'vibrate', offer: 'none' })
  })

  it('hydrates when the phone cannot be read, and switches when it cannot be written', async () => {
    const storage = { ...createMemoryStorage(), get: async () => { throw new Error('locked') }, set: async () => { throw new Error('full') } }
    const store = createRestAlertStore(storage)
    await store.getState().hydrate()
    // Nothing is known: the default shows, but it is not told as the person's choice, and no
    // offer is made that may already be over.
    expect(store.getState()).toMatchObject({ isHydrated: true, mode: 'vibrate', modeKnown: false, offerKnown: false })
    await store.getState().setMode('sound')
    expect(store.getState()).toMatchObject({ mode: 'sound', modeKnown: true, offerKnown: false })
  })

  it('a choice made before the read finished stands', async () => {
    const store = createRestAlertStore(createMemoryStorage({ lyftr_rest_alert: 'sound' }))
    const reading = store.getState().hydrate()
    await store.getState().setMode('off')
    await reading
    expect(store.getState().mode).toBe('off')
  })

  it('a choice made before the read finished does not lose the stored offer, nor the other way round', async () => {
    const first = createRestAlertStore(createMemoryStorage({ lyftr_rest_alert_offer: 'closed' }))
    const reading = first.getState().hydrate()
    await first.getState().setMode('sound')
    await reading
    expect(first.getState()).toMatchObject({ mode: 'sound', offer: 'closed', offerKnown: true })

    const second = createRestAlertStore(createMemoryStorage({ lyftr_rest_alert: 'off', lyftr_rest_alert_offer: 'none' }))
    const again = second.getState().hydrate()
    await second.getState().setOffer('closed')
    await again
    expect(second.getState()).toMatchObject({ mode: 'off', offer: 'closed' })
  })
})
