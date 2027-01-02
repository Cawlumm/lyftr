// The real store with the library stood in for: each answer a store can give.
import { Linking, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

let mockEnvironment = 'bare'
jest.mock('expo-constants', () => ({ __esModule: true, default: { get executionEnvironment() { return mockEnvironment } }, ExecutionEnvironment: { StoreClient: 'storeClient' } }))

const mockSdk = {
  setLogHandler: jest.fn(),
  setLogLevel: jest.fn(),
  configure: jest.fn(),
  addCustomerInfoUpdateListener: jest.fn(),
  getAppUserID: jest.fn(),
  logIn: jest.fn(),
  getCustomerInfo: jest.fn(),
  getOfferings: jest.fn(),
  purchasePackage: jest.fn(),
  restorePurchases: jest.fn(),
  showManageSubscriptions: jest.fn(),
  invalidateCustomerInfoCache: jest.fn(),
  checkTrialOrIntroductoryPriceEligibility: jest.fn(),
  syncPurchasesForResult: jest.fn(),
}
jest.mock('react-native-purchases', () => {
  // The library's own enums, so a code is never a string made up here.
  const types = jest.requireActual('@revenuecat/purchases-typescript-internal')
  return {
    __esModule: true,
    get default() { return mockSdk },
    PURCHASES_ERROR_CODE: types.PURCHASES_ERROR_CODE,
    LOG_LEVEL: types.LOG_LEVEL,
    INTRO_ELIGIBILITY_STATUS: types.INTRO_ELIGIBILITY_STATUS,
  }
})

import { PURCHASES_ERROR_CODE as CODE } from '@revenuecat/purchases-typescript-internal'
import { OPEN_FOR_MS } from './openPurchase'
import { freeDays, LIMITS, recordOf, revenueCat } from './revenuecat'

type Info = Parameters<typeof recordOf>[0]
const entitlement = (productIdentifier: string, expirationDate: string | null) => ({ productIdentifier, expirationDate })
const info = (active?: object, past?: object, subs: Record<string, { willRenew: boolean }> = {}, requestDate = new Date().toISOString()) => ({
  requestDate,
  entitlements: { active: active ? { pro: active } : {}, all: (active ?? past) ? { pro: active ?? past } : {} },
  activeSubscriptions: Object.keys(subs),
  subscriptionsByProductIdentifier: subs,
  managementURL: 'https://store.example/manage',
}) as unknown as Info

const pack = (id: string, priceString: string) => ({ identifier: `$rc_${id}`, product: { identifier: id, priceString } })
const PACKAGES = [pack('pro_monthly', 'CHF 5.00'), pack('pro_yearly', 'CHF 30.00'), pack('pro_once', 'CHF 75.00')]
const YEARLY = info(entitlement('pro_yearly', '2027-06-15T12:00:00Z'))

let signedIn: string | null
let sdkUser: string
let sdkCached: string
const store = () => revenueCat({ apiKey: 'test_madeup', who: () => signedIn })

beforeEach(async () => {
  jest.useRealTimers()
  jest.clearAllMocks()
  await AsyncStorage.clear()
  mockEnvironment = 'bare'
  signedIn = 'SHOP-A'
  sdkUser = ''
  // Without an id the SDK takes the one it kept, or makes one up.
  mockSdk.configure.mockImplementation(({ appUserID }) => { sdkUser = appUserID ?? (sdkCached || '$RCAnonymousID:one') })
  sdkCached = ''
  mockSdk.getAppUserID.mockImplementation(async () => sdkUser)
  mockSdk.logIn.mockImplementation(async (id: string) => { sdkUser = id })
  mockSdk.getCustomerInfo.mockResolvedValue(info())
  mockSdk.getOfferings.mockResolvedValue({ current: { availablePackages: PACKAGES }, all: {} })
  mockSdk.purchasePackage.mockResolvedValue({ customerInfo: YEARLY })
  mockSdk.restorePurchases.mockResolvedValue(info())
  mockSdk.showManageSubscriptions.mockResolvedValue(undefined)
  mockSdk.invalidateCustomerInfoCache.mockResolvedValue(undefined)
  mockSdk.syncPurchasesForResult.mockImplementation(async () => ({ customerInfo: info() }))
})

const fails = (code: string) => Object.assign(new Error('store'), { code })

it('configures with the shop_id, collecting nothing it can switch off', async () => {
  const shop = store()
  expect(mockSdk.configure).not.toHaveBeenCalled()
  await shop.current()
  await shop.current()
  expect(mockSdk.configure).toHaveBeenCalledTimes(1)
  expect(mockSdk.configure).toHaveBeenCalledWith({ apiKey: 'test_madeup', appUserID: 'SHOP-A', automaticDeviceIdentifierCollectionEnabled: false, diagnosticsEnabled: false })
})

it('asks nothing at all without a hosted account', async () => {
  signedIn = null
  await expect(store().current()).rejects.toThrow('nobody to sell to')
  await expect(store().buy('pro_once')).rejects.toThrow('nobody to sell to')
  expect(mockSdk.configure).not.toHaveBeenCalled()
})

it('switches the customer with the account, and never logs out', async () => {
  const shop = store()
  await shop.current()
  signedIn = 'SHOP-B'
  await shop.current()
  expect(mockSdk.logIn).toHaveBeenCalledWith('SHOP-B')
})

it('answers nothing of one account to the next', async () => {
  const shop = store()
  mockSdk.getCustomerInfo.mockImplementation(async () => { signedIn = 'SHOP-B'; return YEARLY })
  await expect(shop.current()).rejects.toThrow('account changed')
})

it('does not ask under the account before when switching fails', async () => {
  const shop = store()
  await shop.current()
  signedIn = 'SHOP-B'
  mockSdk.logIn.mockRejectedValue(fails(CODE.NETWORK_ERROR))
  mockSdk.getCustomerInfo.mockClear()
  await expect(shop.current()).rejects.toThrow()
  expect(mockSdk.getCustomerInfo).not.toHaveBeenCalled()
})

describe('what the store holds', () => {
  it('reads a subscription and its day', () => {
    expect(recordOf(YEARLY)).toEqual({ status: 'on', plan: 'yearly', until: '2027-06-15' })
    expect(recordOf(info(entitlement('pro_monthly', '2027-06-15T12:00:00Z')))).toMatchObject({ plan: 'monthly' })
  })
  it('reads bought once, and whether a subscription still renews beside it', () => {
    expect(recordOf(info(entitlement('pro_once', null)))).toEqual({ status: 'on', plan: 'once', until: null, renews: false })
    expect(recordOf(info(entitlement('pro_once', null), undefined, { pro_yearly: { willRenew: true } }))).toMatchObject({ renews: true })
    expect(recordOf(info(entitlement('pro_once', null), undefined, { pro_yearly: { willRenew: false } }))).toMatchObject({ renews: false })
  })
  it('reads ended and never bought', () => {
    expect(recordOf(info(undefined, entitlement('pro_yearly', '2027-01-10T12:00:00Z'), {}, '2027-01-11T12:00:00Z'))).toEqual({ status: 'ended', until: '2027-01-10' })
    expect(recordOf(info())).toEqual({ status: 'none' })
  })
})

describe('prices', () => {
  it('are the store\'s own words', async () => {
    expect(await store().products()).toEqual([
      { id: 'pro_yearly', price: 'CHF 30.00' }, { id: 'pro_monthly', price: 'CHF 5.00' }, { id: 'pro_once', price: 'CHF 75.00' },
    ])
  })
  it('come from the default offering when none is current', async () => {
    mockSdk.getOfferings.mockResolvedValue({ current: null, all: { default: { availablePackages: PACKAGES } } })
    expect(await store().products()).toHaveLength(3)
  })
  it('fail as a whole when one is missing', async () => {
    mockSdk.getOfferings.mockResolvedValue({ current: { availablePackages: PACKAGES.slice(1) }, all: {} })
    await expect(store().products()).rejects.toThrow('no price')
  })
})

describe('the free days of the yearly plan', () => {
  const offer = (over: object = {}) => ({ price: 0, priceString: 'CHF 0.00', cycles: 1, period: 'P1W', periodUnit: 'WEEK', periodNumberOfUnits: 1, ...over })
  const withOffer = (intro: object | null) => mockSdk.getOfferings.mockResolvedValue({ current: { availablePackages: PACKAGES.map((p) => ({ ...p, product: { ...p.product, introPrice: intro } })) }, all: {} })
  const says = (status: number) => mockSdk.checkTrialOrIntroductoryPriceEligibility.mockResolvedValue({ pro_yearly: { status, description: '' } })
  const days = async () => (await store().products()).map((p) => p.trialDays)

  it('are offered to who the store says can have them, and for the yearly plan only', async () => {
    withOffer(offer())
    says(2)
    expect(await days()).toEqual([7, undefined, undefined])
    expect(mockSdk.checkTrialOrIntroductoryPriceEligibility).toHaveBeenCalledWith(['pro_yearly'])
  })
  it.each([['not known', 0], ['had before', 1], ['no offer', 3]])('are not offered when the store says: %s', async (_, status) => {
    withOffer(offer())
    says(status)
    expect(await days()).toEqual([undefined, undefined, undefined])
  })
  it('are not offered when the store fails, and the prices are there all the same', async () => {
    withOffer(offer())
    mockSdk.checkTrialOrIntroductoryPriceEligibility.mockRejectedValue(new Error('offline'))
    expect(await days()).toEqual([undefined, undefined, undefined])
  })
  it('are not asked for where the product has none', async () => {
    withOffer(null)
    expect(await days()).toEqual([undefined, undefined, undefined])
    expect(mockSdk.checkTrialOrIntroductoryPriceEligibility).not.toHaveBeenCalled()
  })
  it('take their length from the offer', () => {
    const count = (over: object) => freeDays(offer(over) as Parameters<typeof freeDays>[0])
    expect(count({ periodUnit: 'DAY', periodNumberOfUnits: 3 })).toBe(3)
    expect(count({ cycles: 2 })).toBe(14)
    expect(count({ periodUnit: 'MONTH' })).toBeNull()
    expect(count({ price: 1.99 })).toBeNull()
  })
  it.each([[true, 'runs'], [false, 'cancelled']])('run, and renew after: %s', (willRenew, trial) => {
    expect(recordOf(info({ ...entitlement('pro_yearly', '2027-01-07T12:00:00Z'), periodType: 'TRIAL', willRenew }))).toEqual({ status: 'on', plan: 'yearly', until: '2027-01-07', trial })
  })
})

describe('buying', () => {
  it('buys the package of that product', async () => {
    expect(await store().buy('pro_yearly')).toEqual({ outcome: 'bought', record: { status: 'on', plan: 'yearly', until: '2027-06-15' } })
    expect(mockSdk.purchasePackage).toHaveBeenCalledWith(PACKAGES[1])
  })
  it.each([
    [CODE.PURCHASE_CANCELLED_ERROR, 'cancelled'],
    [CODE.PAYMENT_PENDING_ERROR, 'waiting'],
    [CODE.PRODUCT_ALREADY_PURCHASED_ERROR, 'owned'],
  ])('tells code %s as %s', async (code, outcome) => {
    mockSdk.purchasePackage.mockRejectedValue(fails(code))
    expect(await store().buy('pro_once')).toEqual({ outcome })
  })
  it('says another account holds it', async () => {
    mockSdk.purchasePackage.mockRejectedValue(fails(CODE.RECEIPT_ALREADY_IN_USE_ERROR))
    await expect(store().buy('pro_once')).rejects.toMatchObject({ why: 'elsewhere' })
  })
  it.each([CODE.PURCHASE_NOT_ALLOWED_ERROR, CODE.TEST_STORE_SIMULATED_PURCHASE_ERROR])('fails the ordinary way on a refusal (%s)', async (code) => {
    mockSdk.purchasePackage.mockRejectedValue(fails(code))
    await expect(store().buy('pro_once')).rejects.toMatchObject({ code })
  })
  it.each([CODE.STORE_PROBLEM_ERROR, CODE.NETWORK_ERROR, CODE.UNKNOWN_ERROR])('does not say nothing was charged after code %s', async (code) => {
    mockSdk.purchasePackage.mockRejectedValue(fails(code))
    await expect(store().buy('pro_once')).rejects.toMatchObject({ why: 'unsure' })
  })
  it('does not call a purchase without the entitlement bought', async () => {
    mockSdk.purchasePackage.mockResolvedValue({ customerInfo: info() })
    await expect(store().buy('pro_once')).rejects.toMatchObject({ why: 'unsure' })
  })
  it('opens no sheet when the offering does not come', async () => {
    mockSdk.getOfferings.mockRejectedValue(fails(CODE.NETWORK_ERROR))
    await expect(store().buy('pro_once')).rejects.toMatchObject({ code: CODE.NETWORK_ERROR })
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
  })
})

describe('a store that does not answer', () => {
  const never = () => new Promise<never>(() => {})
  const after = async (ms: number, job: Promise<unknown>) => {
    const settled = job.then(() => 'answered', (e: { why?: string }) => e.why ?? 'failed')
    await jest.advanceTimersByTimeAsync(ms)
    return settled
  }
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(() => { jest.useRealTimers() })

  it('lets go of every call', async () => {
    mockSdk.getCustomerInfo.mockImplementation(never)
    mockSdk.getOfferings.mockImplementation(never)
    mockSdk.restorePurchases.mockImplementation(never)
    mockSdk.showManageSubscriptions.mockImplementation(never)
    const shop = store()
    expect(await after(LIMITS.quick, shop.current())).toBe('failed')
    expect(await after(LIMITS.prices, shop.products())).toBe('failed')
    expect(await after(LIMITS.restore, shop.restore())).toBe('failed')
    expect(await after(LIMITS.prices, shop.manage())).toBe('failed')
  })
  it('does not say nothing was charged when a purchase never ends', async () => {
    mockSdk.purchasePackage.mockImplementation(never)
    expect(await after(LIMITS.buy, store().buy('pro_once'))).toBe('unsure')
  })
})

it('restores, and says when another account holds the purchase', async () => {
  mockSdk.restorePurchases.mockResolvedValue(YEARLY)
  expect(await store().restore()).toMatchObject({ status: 'on' })
  mockSdk.restorePurchases.mockRejectedValue(fails(CODE.RECEIPT_ALREADY_IN_USE_ERROR))
  await expect(store().restore()).rejects.toMatchObject({ why: 'elsewhere' })
})

it('opens the store\'s sheet, or its page where there is no sheet', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  await store().manage()
  expect(open).not.toHaveBeenCalled()
  mockSdk.showManageSubscriptions.mockRejectedValue(fails(CODE.UNSUPPORTED_ERROR))
  mockSdk.getCustomerInfo.mockResolvedValue(info())
  await store().manage()
  expect(open).toHaveBeenCalledWith('https://store.example/manage')
})

it('asks for the account\'s own answer when the store has news', async () => {
  const shop = store()
  const heard = jest.fn()
  shop.listen!(heard)
  await shop.current()
  const changed = mockSdk.addCustomerInfoUpdateListener.mock.calls[0][0]
  mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
  // Whatever the news carries is not taken.
  changed(info())
  await new Promise((done) => setImmediate(done))
  expect(heard).toHaveBeenCalledWith('SHOP-A', expect.objectContaining({ status: 'on' }))
  heard.mockClear()
  signedIn = null
  changed(YEARLY)
  await new Promise((done) => setImmediate(done))
  expect(heard).not.toHaveBeenCalled()
})

describe('an old answer read after its day', () => {
  // The SDK calls an entitlement expired by the phone's clock once its copy is three days old.
  const stale = info(undefined, entitlement('pro_monthly', '2027-02-01T12:00:00Z'), {}, '2027-01-02T12:00:00Z')

  it('says nothing: the store had not yet seen that day', async () => {
    expect(recordOf(stale)).toBeNull()
    mockSdk.getCustomerInfo.mockResolvedValue(stale)
    await expect(store().current()).rejects.toThrow('old answer')
  })
})

const bought = (productIdentifier: string, expires: string | null = null) => info(entitlement(productIdentifier, expires))
const notes = async () => JSON.parse((await AsyncStorage.getItem('lyftr_pro_open')) ?? 'null')

describe('before the sheet opens', () => {
  it('asks the store anew', async () => {
    await store().buy('pro_yearly')
    expect(mockSdk.invalidateCustomerInfoCache).toHaveBeenCalled()
    expect(mockSdk.getCustomerInfo.mock.invocationCallOrder[0]).toBeLessThan(mockSdk.purchasePackage.mock.invocationCallOrder[0])
  })
  it('sells nothing to somebody who turns out to have Pro', async () => {
    mockSdk.getCustomerInfo.mockResolvedValue(bought('pro_yearly', '2027-06-15T12:00:00Z'))
    expect(await store().buy('pro_monthly')).toMatchObject({ outcome: 'owned', record: { status: 'on' } })
    mockSdk.getCustomerInfo.mockResolvedValue(bought('pro_once'))
    expect(await store().buy('pro_once')).toMatchObject({ outcome: 'owned' })
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
  })
  it('lets a subscriber buy it once', async () => {
    mockSdk.getCustomerInfo.mockResolvedValue(bought('pro_yearly', '2027-06-15T12:00:00Z'))
    mockSdk.purchasePackage.mockResolvedValue({ customerInfo: bought('pro_once') })
    expect(await store().buy('pro_once', { instead: true })).toMatchObject({ outcome: 'bought' })
  })
  it('opens no sheet without an answer, and says nothing was charged', async () => {
    mockSdk.getCustomerInfo.mockRejectedValue(fails(CODE.NETWORK_ERROR))
    await expect(store().buy('pro_once')).rejects.toMatchObject({ code: CODE.NETWORK_ERROR })
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
  })
  it('opens no sheet for another account than the one that asked', async () => {
    mockSdk.getOfferings.mockImplementation(async () => { signedIn = 'SHOP-B'; return { current: { availablePackages: PACKAGES }, all: {} } })
    await expect(store().buy('pro_once')).rejects.toThrow()
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
  })
  it('sells one thing at a time', async () => {
    const shop = store()
    const [first, second] = await Promise.all([shop.buy('pro_yearly'), shop.buy('pro_once')])
    expect([first.outcome, second.outcome]).toEqual(['bought', 'cancelled'])
    expect(mockSdk.purchasePackage).toHaveBeenCalledTimes(1)
  })
})

describe('a purchase that is still open', () => {
  const open = async (code: string) => {
    mockSdk.purchasePackage.mockRejectedValue(fails(code))
    const shop = store()
    await shop.buy('pro_yearly').catch(() => {})
    return shop
  }

  it.each([[CODE.PAYMENT_PENDING_ERROR, 'waiting'], [CODE.NETWORK_ERROR, 'unsure']])('is noted by account and product (%s)', async (code, state) => {
    await open(code)
    expect(await notes()).toMatchObject([{ shopId: 'SHOP-A', product: 'pro_yearly', state }])
  })
  it('is noted before the sheet opens', async () => {
    let during: unknown
    mockSdk.purchasePackage.mockImplementation(async () => { during = await notes(); return { customerInfo: YEARLY } })
    await store().buy('pro_yearly')
    expect(during).toMatchObject([{ product: 'pro_yearly', state: 'unsure' }])
    expect(await notes()).toEqual([])
  })
  it.each([CODE.PURCHASE_CANCELLED_ERROR, CODE.PURCHASE_NOT_ALLOWED_ERROR])('leaves no note after %s', async (code) => {
    await open(code)
    expect(await notes()).toEqual([])
  })
  it('keeps the SDK on its account: another one gets no answer', async () => {
    await open(CODE.PAYMENT_PENDING_ERROR)
    signedIn = 'SHOP-B'
    for (const shop of [store(), store()]) {
      await expect(shop.current()).rejects.toMatchObject({ why: 'held' })
      await expect(shop.products()).rejects.toMatchObject({ why: 'held' })
      await expect(shop.buy('pro_once')).rejects.toMatchObject({ why: 'held' })
    }
    expect(mockSdk.logIn).not.toHaveBeenCalled()
    // A fresh start of the app configures with that account too, never with the one signed in.
    expect(mockSdk.configure.mock.calls.map(([c]) => c.appUserID)).toEqual(['SHOP-A', 'SHOP-A', 'SHOP-A'])
  })

  const laterBy = (ms: number) => { const at = Date.now() + ms; jest.spyOn(Date, 'now').mockReturnValue(at); return new Date(at).toISOString() }
  afterEach(() => { jest.restoreAllMocks() })

  it('when its time is up, asks as its own account first and only then switches', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    signedIn = 'SHOP-B'
    const then = laterBy(OPEN_FOR_MS.waiting + 1)
    const asked: string[] = []
    mockSdk.getCustomerInfo.mockImplementation(async () => { asked.push(sdkUser); return info(undefined, undefined, {}, then) })
    await expect(shop.current()).resolves.toEqual({ status: 'none' })
    expect(asked).toEqual(['SHOP-A', 'SHOP-B'])
    expect(mockSdk.invalidateCustomerInfoCache).toHaveBeenCalled()
    expect(await notes()).toEqual([])
  })
  it('does not switch on an answer from before the note, or on none', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    signedIn = 'SHOP-B'
    laterBy(OPEN_FOR_MS.waiting + 1)
    mockSdk.getCustomerInfo.mockResolvedValue(info(undefined, undefined, {}, '2020-01-01T00:00:00Z'))
    await expect(shop.current()).rejects.toMatchObject({ why: 'held' })
    mockSdk.getCustomerInfo.mockRejectedValue(fails(CODE.NETWORK_ERROR))
    await expect(shop.current()).rejects.toMatchObject({ why: 'held' })
    expect(mockSdk.logIn).not.toHaveBeenCalled()
  })
  it('frees the next account at once when the purchase has arrived', async () => {
    await open(CODE.PAYMENT_PENDING_ERROR)
    signedIn = 'SHOP-B'
    mockSdk.getCustomerInfo.mockImplementation(async () => (sdkUser === 'SHOP-A' ? YEARLY : info()))
    await expect(store().current()).resolves.toEqual({ status: 'none' })
    expect(sdkUser).toBe('SHOP-B')
    expect(await notes()).toEqual([])
  })
  it('ends when its product arrives, and not with another one', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    for (const other of [bought('pro_monthly', '2027-06-15T12:00:00Z'), bought('pro_once')]) {
      mockSdk.getCustomerInfo.mockResolvedValue(other)
      await shop.current()
      expect(await notes()).toHaveLength(1)
    }
    mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
    await shop.current()
    expect(await notes()).toEqual([])
  })
  it('keeps a waiting year when it is then bought once', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    mockSdk.purchasePackage.mockResolvedValue({ customerInfo: bought('pro_once') })
    expect(await shop.buy('pro_once', { again: true })).toMatchObject({ outcome: 'bought' })
    expect(await notes()).toMatchObject([{ product: 'pro_yearly', state: 'waiting' }])
  })
  it('keeps one note for each product that waits', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    await shop.buy('pro_monthly', { again: true })
    expect(await notes()).toMatchObject([{ product: 'pro_yearly' }, { product: 'pro_monthly' }])
  })
  it('opens no second sheet while one waits without being told to', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    mockSdk.purchasePackage.mockClear()
    for (const id of ['pro_yearly', 'pro_once'] as const) expect(await shop.buy(id)).toEqual({ outcome: 'alreadyWaiting' })
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
    await shop.buy('pro_yearly', { again: true })
    expect(mockSdk.purchasePackage).toHaveBeenCalledTimes(1)
  })
  it('has the store look before a new sheet while one is unsure, without restoring', async () => {
    const shop = await open(CODE.NETWORK_ERROR)
    mockSdk.purchasePackage.mockClear()
    mockSdk.syncPurchasesForResult.mockResolvedValue({ customerInfo: YEARLY })
    expect(await shop.buy('pro_monthly')).toMatchObject({ outcome: 'owned', record: { status: 'on' } })
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
    expect(mockSdk.restorePurchases).not.toHaveBeenCalled()
  })
  it('restores there in Expo Go, which cannot do the other', async () => {
    mockEnvironment = 'storeClient'
    const shop = await open(CODE.NETWORK_ERROR)
    mockSdk.restorePurchases.mockResolvedValue(YEARLY)
    expect(await shop.buy('pro_monthly')).toMatchObject({ outcome: 'owned' })
    expect(mockSdk.syncPurchasesForResult).not.toHaveBeenCalled()
  })
  it('opens the sheet after a look that found nothing, and none after one that failed', async () => {
    const shop = await open(CODE.NETWORK_ERROR)
    mockSdk.purchasePackage.mockClear().mockResolvedValue({ customerInfo: YEARLY })
    mockSdk.syncPurchasesForResult.mockRejectedValueOnce(fails(CODE.NETWORK_ERROR))
    await expect(shop.buy('pro_yearly')).rejects.toMatchObject({ why: 'unsure' })
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
    expect(await shop.buy('pro_yearly')).toMatchObject({ outcome: 'bought' })
    expect(mockSdk.syncPurchasesForResult.mock.invocationCallOrder[1]).toBeLessThan(mockSdk.purchasePackage.mock.invocationCallOrder[0])
  })

  // Bought once beside a subscription is paid twice: only who chose that may.
  describe('once, for somebody who does not know of their subscription', () => {
    const noSheet = async (shop: ReturnType<typeof store>) => {
      mockSdk.purchasePackage.mockClear()
      expect(await shop.buy('pro_once')).toMatchObject({ outcome: 'owned', record: { status: 'on', plan: 'yearly' } })
      expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
    }
    it('after an unsure year that was charged', async () => {
      const shop = await open(CODE.NETWORK_ERROR)
      mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
      await noSheet(shop)
    })
    it('when only the look finds the year', async () => {
      const shop = await open(CODE.NETWORK_ERROR)
      mockSdk.syncPurchasesForResult.mockResolvedValue({ customerInfo: YEARLY })
      await noSheet(shop)
    })
    it('when the year was bought on a second phone', async () => {
      mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
      await noSheet(store())
    })
  })

  it('sells nothing while an earlier switch of the account still runs', async () => {
    jest.useFakeTimers()
    const shop = store()
    await shop.current()
    signedIn = 'SHOP-B'
    let done = () => {}
    mockSdk.logIn.mockImplementationOnce((id: string) => new Promise<void>((resolve) => { done = () => { sdkUser = id; resolve() } }))
    const late = shop.current().catch(() => {})
    await jest.advanceTimersByTimeAsync(LIMITS.quick)
    await late
    signedIn = 'SHOP-A'
    await expect(shop.buy('pro_once')).rejects.toThrow('still')
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
    done()
    await jest.advanceTimersByTimeAsync(0)
    expect(await shop.buy('pro_once')).toMatchObject({ outcome: 'bought' })
    jest.useRealTimers()
  })
  it('is not refused by the store\'s news coming in just before the sheet', async () => {
    const shop = store()
    shop.listen!(() => {})
    await shop.current()
    const changed = mockSdk.addCustomerInfoUpdateListener.mock.calls[0][0]
    let told = false
    mockSdk.getAppUserID.mockImplementation(async () => {
      // The note is written: the next step is the sheet.
      if (!told && (await notes())?.length) { told = true; changed(info()) }
      return sdkUser
    })
    expect(await shop.buy('pro_once')).toMatchObject({ outcome: 'bought' })
    expect(told).toBe(true)
  })
  it('keeps the note when the SDK is on another account after the sheet', async () => {
    mockSdk.purchasePackage.mockImplementation(async () => { sdkUser = 'SHOP-B'; return { customerInfo: YEARLY } })
    await expect(store().buy('pro_yearly')).rejects.toMatchObject({ why: 'unsure' })
    expect(await notes()).toMatchObject([{ shopId: 'SHOP-A', product: 'pro_yearly' }])
  })

  it('goes by the store\'s own date, so a phone whose clock is ahead holds nobody past the time', async () => {
    const ahead = 10 * 24 * 3600_000
    mockSdk.getCustomerInfo.mockResolvedValue(info(undefined, undefined, {}, '2027-01-01T00:00:00Z'))
    const real = Date.now()
    jest.spyOn(Date, 'now').mockReturnValue(real + ahead)
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    expect(await notes()).toMatchObject([{ since: Date.parse('2027-01-01T00:00:00Z') }])
    jest.spyOn(Date, 'now').mockReturnValue(real + ahead + OPEN_FOR_MS.waiting + 1)
    // The same answer as before the sheet says nothing about it; a newer one does.
    await shop.current()
    expect(await notes()).toHaveLength(1)
    mockSdk.getCustomerInfo.mockResolvedValue(info(undefined, undefined, {}, '2027-01-05T00:00:00Z'))
    await shop.current()
    expect(await notes()).toEqual([])
  })
  it('is over when a restore shows that nothing was charged', async () => {
    const shop = await open(CODE.NETWORK_ERROR)
    await shop.restore()
    expect(await notes()).toEqual([])
  })
  it('stays waiting after a restore without it, and after a second try that ends unsure or cancelled', async () => {
    const shop = await open(CODE.PAYMENT_PENDING_ERROR)
    await shop.restore()
    for (const code of [CODE.PURCHASE_CANCELLED_ERROR, CODE.NETWORK_ERROR]) {
      mockSdk.purchasePackage.mockRejectedValue(fails(code))
      await shop.buy('pro_yearly', { again: true }).catch(() => {})
      expect(await notes()).toMatchObject([{ product: 'pro_yearly', state: 'waiting' }])
    }
  })
  it('does not say nothing was charged when the account changed under the sheet', async () => {
    mockSdk.purchasePackage.mockImplementation(async () => { signedIn = 'SHOP-B'; return { customerInfo: YEARLY } })
    await expect(store().buy('pro_yearly')).rejects.toMatchObject({ why: 'unsure' })
    // It was posted under the account that bought it, so there is nothing left to hold.
    expect(await notes()).toEqual([])
  })
  it('stays noted for its account when it starts to wait and the account is another by then', async () => {
    mockSdk.purchasePackage.mockImplementation(async () => { signedIn = 'SHOP-B'; throw fails(CODE.PAYMENT_PENDING_ERROR) })
    await expect(store().buy('pro_yearly')).rejects.toMatchObject({ why: 'unsure' })
    expect(await notes()).toMatchObject([{ shopId: 'SHOP-A', state: 'waiting' }])
  })

  it('counts a note from the future as made now, and writes that down', async () => {
    await AsyncStorage.setItem('lyftr_pro_open', JSON.stringify([{ shopId: 'SHOP-A', product: 'pro_yearly', state: 'waiting', at: Date.now() + 90 * 24 * 3600_000, since: 0 }]))
    expect(await store().open!()).toHaveLength(1)
    expect((await notes())[0].at).toBeLessThanOrEqual(Date.now())
  })
  it.each(['{', '"x"', '{"shopId":"SHOP-B"}', '[null,{"shopId":"SHOP-B"}]'])('removes a note it cannot read (%s)', async (raw) => {
    await AsyncStorage.setItem('lyftr_pro_open', raw)
    await expect(store().current()).resolves.toEqual({ status: 'none' })
    expect(await notes() ?? []).toEqual([])
  })
})

it('does not ask Expo Go for what it cannot do', async () => {
  mockEnvironment = 'storeClient'
  await store().buy('pro_yearly')
  expect(mockSdk.invalidateCustomerInfoCache).not.toHaveBeenCalled()
})

it.each([CODE.CONFIGURATION_ERROR, CODE.PURCHASE_INVALID_ERROR])('does not say nothing was charged after code %s, which can follow a charge', async (code) => {
  mockSdk.purchasePackage.mockRejectedValue(fails(code))
  await expect(store().buy('pro_once')).rejects.toMatchObject({ why: 'unsure' })
})

describe('with a server of one\'s own in between, where nobody is a buyer', () => {
  it('starts nothing, and asks and tells nothing', async () => {
    signedIn = null
    const shop = store()
    for (const call of [shop.current(), shop.products(), shop.buy('pro_yearly'), shop.restore(), shop.manage()]) await expect(call).rejects.toThrow('nobody to sell to')
    expect(mockSdk.configure).not.toHaveBeenCalled()
    expect(mockSdk.getAppUserID).not.toHaveBeenCalled()
  })
  it('stays with the account it was set to, and gives that one\'s own answer on the way back', async () => {
    const shop = store()
    mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
    await shop.current()
    signedIn = null
    await expect(shop.current()).rejects.toThrow('nobody to sell to')
    signedIn = 'SHOP-A'
    expect(await shop.current()).toMatchObject({ status: 'on' })
    expect(mockSdk.logIn).not.toHaveBeenCalled()
  })
  it('keeps an open purchase for its account: back as another, that account is asked first and holds the switch', async () => {
    const shop = store()
    mockSdk.purchasePackage.mockRejectedValue(fails(CODE.PAYMENT_PENDING_ERROR))
    await shop.buy('pro_yearly')
    signedIn = null
    await expect(shop.current()).rejects.toThrow('nobody to sell to')
    expect(await notes()).toMatchObject([{ shopId: 'SHOP-A', product: 'pro_yearly', state: 'waiting' }])
    signedIn = 'SHOP-B'
    await expect(shop.current()).rejects.toMatchObject({ why: 'held' })
    expect(mockSdk.logIn).not.toHaveBeenCalled()
    // It came while nobody was a buyer here.
    mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
    signedIn = 'SHOP-A'
    expect(await shop.current()).toMatchObject({ status: 'on' })
    expect(await notes()).toEqual([])
  })
  it('a purchase whose sheet was up when the server changed is never called nothing', async () => {
    const shop = store()
    mockSdk.purchasePackage.mockImplementation(async () => { signedIn = null; return { customerInfo: YEARLY } })
    await expect(shop.buy('pro_yearly')).rejects.toThrow()
    // Paid under the account that bought it, which finds it there.
    signedIn = 'SHOP-A'
    mockSdk.getCustomerInfo.mockResolvedValue(YEARLY)
    expect(await shop.current()).toMatchObject({ status: 'on' })
  })
})

describe('Google Play', () => {
  const os = Platform.OS
  beforeEach(() => { Platform.OS = 'android' })
  afterEach(() => { Platform.OS = os })

  const WEEK = { price: 0, priceString: '$0', cycles: 1, period: 'P1W', periodUnit: 'DAY', periodNumberOfUnits: 7 }
  const named = (id: string, price: string, introPrice: object | null = null) => ({ identifier: `$rc_${id}`, product: { identifier: id, priceString: price, introPrice } })
  const google = (introPrice: object | null = WEEK) => [named('pro_yearly:yearly', '$30', introPrice), named('pro_monthly:monthly', '$5'), named('pro_once', '$75')]
  const offers = (packages: object[]) => mockSdk.getOfferings.mockResolvedValue({ current: { availablePackages: packages }, all: {} })
  // As its SDK gives them: active ones with the base plan, their details and the entitlement without.
  const held = (active: object, subs: Record<string, object> = {}) => ({
    ...info({ willRenew: true, periodType: 'NORMAL', store: 'PLAY_STORE', ...active }),
    activeSubscriptions: Object.keys(subs),
    subscriptionsByProductIdentifier: Object.fromEntries(Object.entries(subs).map(([id, sub]) => [id.split(':')[0], { willRenew: true, isActive: true, ...sub }])),
  }) as unknown as Info
  const YEAR = held({ productIdentifier: 'pro_yearly', productPlanIdentifier: 'yearly', expirationDate: '2027-06-15T12:00:00Z' }, { 'pro_yearly:yearly': { store: 'PLAY_STORE' } })
  const FROM_IPHONE = held({ productIdentifier: 'pro_yearly', store: 'APP_STORE', expirationDate: '2027-06-15T12:00:00Z' }, { pro_yearly: { store: 'APP_STORE', managementURL: 'https://apple.example/subs' } })

  it('finds the plans by their product, and the free week by the offer: the question is never answered there', async () => {
    offers(google())
    mockSdk.checkTrialOrIntroductoryPriceEligibility.mockResolvedValue({ pro_yearly: { status: 0 } })
    expect(await store().products()).toEqual([{ id: 'pro_yearly', price: '$30', trialDays: 7 }, { id: 'pro_monthly', price: '$5' }, { id: 'pro_once', price: '$75' }])
    // Google leaves the offer out for who had it.
    offers(google(null))
    expect((await store().products())[0]).toEqual({ id: 'pro_yearly', price: '$30' })
  })

  it('buys the package whose price was shown, and its note goes when it arrives', async () => {
    const packages = google()
    offers(packages)
    mockSdk.purchasePackage.mockResolvedValue({ customerInfo: YEAR })
    expect(await store().buy('pro_yearly')).toEqual({ outcome: 'bought', record: { status: 'on', plan: 'yearly', until: '2027-06-15', store: 'google' } })
    expect(mockSdk.purchasePackage).toHaveBeenCalledWith(packages[0])
  })

  it('notes a payment that is not through, and ends the note when the plan is there', async () => {
    offers(google())
    const shop = store()
    mockSdk.purchasePackage.mockRejectedValue(fails(CODE.PAYMENT_PENDING_ERROR))
    expect(await shop.buy('pro_yearly')).toEqual({ outcome: 'waiting' })
    expect(await shop.open!()).toMatchObject([{ product: 'pro_yearly', state: 'waiting' }])
    expect(await shop.buy('pro_monthly')).toEqual({ outcome: 'alreadyWaiting' })
    // Bought once meanwhile: the year is among the active ones only, by its long name.
    mockSdk.getCustomerInfo.mockResolvedValue(held({ productIdentifier: 'pro_once', expirationDate: null }, { 'pro_yearly:yearly': { store: 'PLAY_STORE' } }))
    await shop.current()
    expect(await shop.open!()).toEqual([])
  })

  it('sees a subscription that still renews beside what was bought once', () => {
    expect(recordOf(held({ productIdentifier: 'pro_once', expirationDate: null }, { 'pro_yearly:yearly': { store: 'PLAY_STORE' } }))).toMatchObject({ plan: 'once', renews: true, store: 'google' })
  })

  it('never sells beside a subscription of the other store, not even once', async () => {
    offers(google())
    mockSdk.getCustomerInfo.mockResolvedValue(FROM_IPHONE)
    for (const id of ['pro_yearly', 'pro_monthly', 'pro_once'] as const) {
      expect(await store().buy(id, { again: true, instead: true })).toMatchObject({ outcome: 'owned', record: { status: 'on', store: 'apple' } })
    }
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled()
  })

  it.each([
    ['its own', 'android', () => YEAR, 'https://store.example/manage'],
    ['Apple\'s on Android', 'android', () => FROM_IPHONE, 'https://apple.example/subs'],
    ['Google\'s on an iPhone', 'ios', () => YEAR, 'https://store.example/manage'],
  ] as const)('opens the page of the store that holds it: %s', async (_, phone, customer, page) => {
    Platform.OS = phone
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    // The library refuses this on Android.
    if (phone === 'android') mockSdk.showManageSubscriptions.mockRejectedValue(new Error('unsupported'))
    mockSdk.getCustomerInfo.mockResolvedValue(customer())
    await store().manage()
    expect(open).toHaveBeenCalledWith(page)
    if (phone === 'ios') expect(mockSdk.showManageSubscriptions).not.toHaveBeenCalled()
  })
})
