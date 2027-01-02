// The real store, through RevenueCat. Loaded only where keys.ts gives a key (shop/index.ts), and
// configured with a hosted account's shop_id, never with a number or an address of the account.
//
// Only custom ids are used: the SDK is configured with one and switched with logIn, never logOut, so
// it makes no anonymous customer (revenuecat.com/docs/customers/identifying-customers).
import { Linking, Platform } from 'react-native'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import Purchases, { INTRO_ELIGIBILITY_STATUS, LOG_LEVEL, PURCHASES_ERROR_CODE, type CustomerInfo, type PurchasesIntroPrice, type PurchasesPackage } from 'react-native-purchases'
import { instantToDay, type ProPlan, type ProRecord, type ProStore } from '@lyftr/shared'
import { dropOpen, keepOpen, openPurchases, standing } from './openPurchase'
import { storeElsewhere, StoreError, type Product, type ProductId, type Purchase, type Shop, type Told } from './shop'

/** How long each kind of call may take. A purchase and a restore wait on a person at the store's sheet. */
export const LIMITS = { quick: 8_000, prices: 15_000, trial: 4_000, restore: 120_000, buy: 600_000 }

const ENTITLEMENT = 'pro'
const PLANS: Record<ProductId, ProPlan> = { pro_yearly: 'yearly', pro_monthly: 'monthly', pro_once: 'once' }
/** The only one with free days. */
const WITH_TRIAL: ProductId = 'pro_yearly'
const IDS = Object.keys(PLANS) as ProductId[]

// Google's subscriptions are named `product:base plan` in an offering and among the active ones, and by the
// product alone elsewhere (purchases-android, CustomerInfoFactory.kt).
const bare = (id: string) => id.split(':')[0]
const STORES: Partial<Record<string, ProStore>> = { APP_STORE: 'apple', MAC_APP_STORE: 'apple', PLAY_STORE: 'google' }
const heldBy = (store: string | undefined) => { const at = STORES[store ?? '']; return at ? { store: at } : null }

// The store said no before any money could move. A configuration or an invalid-purchase error is not
// among these: the SDK also gives them for what its server answers after the charge
// (purchases-ios, BackendErrorCode.swift).
const REFUSED: readonly string[] = [
  PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR,
  PURCHASES_ERROR_CODE.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR,
  PURCHASES_ERROR_CODE.INSUFFICIENT_PERMISSIONS_ERROR,
  PURCHASES_ERROR_CODE.TEST_STORE_SIMULATED_PURCHASE_ERROR,
]
const codeOf = (error: unknown) => (error as { code?: string } | null)?.code

function within<T>(ms: number, job: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('store: no answer')), ms) })
  return Promise.race([job, late]).finally(() => clearTimeout(timer))
}

const subscriptionOf = (info: CustomerInfo, id: string) => info.subscriptionsByProductIdentifier[id] ?? info.subscriptionsByProductIdentifier[bare(id)]

/**
 * What the store's answer says, or null where it says nothing: the SDK calls an entitlement expired by
 * the phone's clock once its kept copy is three days old (purchases-ios, CustomerInfo+ActiveDates.swift),
 * so "ended" is believed only of an answer the store gave after the day it ended. One still active by a
 * clock that is behind is what the store last said, and stands.
 */
export function recordOf(info: CustomerInfo): ProRecord | null {
  const active = info.entitlements.active[ENTITLEMENT]
  const day = (at: string | null) => (at ? instantToDay(at) : null)
  if (!active) {
    const past = info.entitlements.all[ENTITLEMENT]
    if (!past) return { status: 'none' }
    if (past.expirationDate && Date.parse(info.requestDate) < Date.parse(past.expirationDate)) return null
    return { status: 'ended', until: day(past.expirationDate) }
  }
  // Bought once is the only one without an end.
  if (!active.expirationDate) {
    const billed = info.activeSubscriptions.map((id) => subscriptionOf(info, id)).find((sub) => sub?.willRenew)
    return { status: 'on', plan: 'once', until: null, renews: !!billed, ...heldBy(billed?.store) }
  }
  const plan = PLANS[bare(active.productIdentifier) as ProductId] ?? 'yearly'
  const trial = active.periodType === 'TRIAL' ? { trial: active.willRenew ? 'runs' as const : 'cancelled' as const } : null
  return { status: 'on', plan, until: day(active.expirationDate), ...trial, ...heldBy(active.store) }
}

const DAYS: Record<string, number | undefined> = { DAY: 1, WEEK: 7 }

/** The days an offer is free; null where it costs something, or is counted in months. */
export function freeDays(offer: PurchasesIntroPrice | null | undefined): number | null {
  const unit = DAYS[offer?.periodUnit ?? '']
  return offer && offer.price === 0 && unit ? unit * offer.periodNumberOfUnits * offer.cycles : null
}

const known = (info: CustomerInfo): ProRecord => {
  const record = recordOf(info)
  if (!record) throw new Error('store: only an old answer')
  return record
}

// The product itself, not Pro by another one: bought once does not end a year that waits.
const arrived = (info: CustomerInfo, product: ProductId) =>
  [info.entitlements.active[ENTITLEMENT]?.productIdentifier ?? '', ...info.activeSubscriptions].some((id) => bare(id) === product)

/**
 * Takes this account's answer to its open purchases: one is over once its product is there, or once its
 * time is up and the store has answered since it was made.
 */
const settle = (shopId: string, info: CustomerInfo) => dropOpen((note) =>
  note.shopId === shopId && (arrived(info, note.product) || (!standing(note) && Date.parse(info.requestDate) > note.since)))

const openOf = async (shopId: string) => (await openPurchases()).filter((note) => note.shopId === shopId)

// Expo Go cannot drop the SDK's kept answer, nor sync purchases.
const inExpoGo = () => Constants.executionEnvironment === ExecutionEnvironment.StoreClient

// The SDK's kept answer is from before the purchase. Expo Go has no way to drop it, and the SDK's
// refusal there would be a promise nobody catches.
async function forget(): Promise<void> {
  if (!inExpoGo()) await Purchases.invalidateCustomerInfoCache()
}

/** The account's answer, asked anew where a purchase of it is open. */
async function ask(shopId: string): Promise<CustomerInfo> {
  const open = (await openOf(shopId)).length > 0
  if (open) await forget()
  const info = await Purchases.getCustomerInfo()
  if (open) await settle(shopId, info)
  return info
}

/** `who`: the shop_id of the account signed in now, or null. */
export function revenueCat({ apiKey, who }: { apiKey: string; who: () => string | null }): Shop {
  let configured = false
  let heard: ((shopId: string, record: ProRecord) => void) | null = null
  let buying = false

  // Who the SDK is set to.
  const holder = () => Purchases.getAppUserID()

  const setTo = async (id: string) => {
    if (!configured) {
      // The SDK's own handler writes errors to the console, a cancelled purchase among them.
      Purchases.setLogHandler((_level, message) => { if (__DEV__) console.debug(`[shop] ${message}`) })
      void Purchases.setLogLevel(LOG_LEVEL.WARN)
      Purchases.configure({
        apiKey,
        appUserID: id,
        // No advertising identifier. The vendor identifier still goes with each request: this version
        // of the library cannot switch that off (docs/guides/demo-and-registration.md).
        automaticDeviceIdentifierCollectionEnabled: false,
        diagnosticsEnabled: false,
      })
      configured = true
      Purchases.addCustomerInfoUpdateListener(changed)
    }
    if ((await holder()) !== id) await Purchases.logIn(id)
  }

  // Another account's open purchase is asked for as that account first, so that what arrived is posted
  // there (openPurchase.ts). Only then is the SDK switched.
  const switchTo = async (id: string) => {
    const others = new Set((await openPurchases()).map((note) => note.shopId))
    others.delete(id)
    for (const other of others) {
      await setTo(other)
      // No answer leaves the note.
      await ask(other).catch(() => {})
      if ((await openOf(other)).length) throw new StoreError('held')
    }
    await setTo(id)
  }

  // One switch at a time, and none that holds up the next for ever. One that was given up on may still
  // run, and can yet set the SDK to its account: no sheet opens while it does.
  let switching: Promise<unknown> = Promise.resolve()
  let givenUp = 0
  // The SDK set to the account that is signed in.
  const ready = async (): Promise<string> => {
    const id = who()
    if (!id) throw new Error('store: nobody to sell to')
    const done = switching.then(() => {
      let ended = false
      const job = switchTo(id).finally(() => { ended = true })
      return within(LIMITS.quick, job).catch((error) => {
        // Out of time, not failed: it is counted until it ends.
        if (!ended) {
          givenUp++
          void job.catch(() => {}).finally(() => { givenUp-- })
        }
        throw error
      })
    })
    switching = done.catch(() => {})
    await done
    return id
  }

  // What came back is only used if the account is still the one that asked.
  const still = async (id: string) => {
    if (who() !== id || (await holder()) !== id) throw new Error('store: the account changed')
  }
  const call = <T,>(ms: number, job: () => Promise<T>): Promise<T> => within(ms, (async () => {
    const id = await ready()
    const answer = await job()
    await still(id)
    return answer
  })())

  const current = () => call(LIMITS.quick, async () => known(await ask(await holder())))

  // The news itself is not read: it may be of the account before. The account's own is asked for.
  function changed(): void {
    const id = who()
    if (!id || !heard) return
    current().then((record) => { if (who() === id) heard?.(id, record) }, () => {})
  }

  const packages = async (): Promise<Map<string, PurchasesPackage>> => {
    const offerings = await Purchases.getOfferings()
    const offering = offerings.current ?? offerings.all.default
    return new Map((offering?.availablePackages ?? []).map((p) => [bare(p.product.identifier), p]))
  }

  // The product says what the offer is, the store whether this person can still have it. Not known is a no:
  // the prices do not wait for it, and the store's own sheet says the same either way. Google answers by the
  // offer itself: it leaves out what this person cannot have, buying takes the one that is there, and the
  // question always gets "not known" (purchases-hybrid-common, common.kt).
  const trialOf = async (offer: PurchasesIntroPrice | null | undefined): Promise<number | null> => {
    const days = freeDays(offer)
    if (!days || Platform.OS === 'android') return days
    const answer = await within(LIMITS.trial, Purchases.checkTrialOrIntroductoryPriceEligibility([WITH_TRIAL])).catch(() => null)
    return answer?.[WITH_TRIAL]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE ? days : null
  }

  // Everything the store has is posted, and the account's answer after it comes back.
  const looked = async (look: () => Promise<CustomerInfo>): Promise<CustomerInfo> => {
    try {
      const info = await look()
      const shopId = await holder()
      // What was unsure and is not there now charged nothing.
      await dropOpen((note) => note.shopId === shopId && note.state === 'unsure')
      await settle(shopId, info)
      return info
    } catch (error) {
      if (codeOf(error) === PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR) throw new StoreError('elsewhere')
      throw error
    }
  }
  const restore = () => looked(() => Purchases.restorePurchases())
  // The look nobody asked for: a restore may ask for the password and is for the person to start.
  const sync = () => (inExpoGo() ? restore() : looked(async () => (await Purchases.syncPurchasesForResult()).customerInfo))

  const purchase = async (id: ProductId, { again, instead }: Told): Promise<Purchase> => {
    // Nothing can have been charged before the sheet opens, so these fail the ordinary way. The store is
    // asked anew first: somebody who has Pro is not sold it again, but a subscriber who chose to may buy
    // it once.
    const [buyer, chosen, info] = await within(LIMITS.prices, (async () => {
      const buyer = await ready()
      await forget()
      const info = await Purchases.getCustomerInfo()
      const chosen = (await packages()).get(id)
      await still(buyer)
      return [buyer, chosen, info] as const
    })())
    await settle(buyer, info)
    // Never beside a subscription of the other store: this one can neither show nor end it.
    const owns = (record: ProRecord) => record.status === 'on' && !(instead && record.plan !== 'once' && id === 'pro_once' && !storeElsewhere(record))
    const has = known(info)
    if (owns(has)) return { outcome: 'owned', record: has }

    const open = (await openOf(buyer)).filter(standing)
    // Both can be approved, and both are then paid: only somebody who was told so goes on.
    if (!again && open.some((note) => note.state === 'waiting')) return { outcome: 'alreadyWaiting' }
    let latest = info
    if (open.some((note) => note.state === 'unsure')) {
      // The earlier one may have been paid: the store is made to look before a second sheet.
      latest = await within(LIMITS.restore, sync()).catch((error) => {
        throw error instanceof StoreError ? error : new StoreError('unsure')
      })
      await still(buyer)
      const found = known(latest)
      if (owns(found)) return { outcome: 'owned', record: found }
    }
    if (!chosen) throw new Error(`store: ${id} is not offered`)

    // Noted before the sheet opens, so that an app stopped under it still knows. A request that already
    // waits for this product stays as it is, whatever this try comes to.
    const before = (await openOf(buyer)).find((note) => note.product === id) ?? null
    const since = Date.parse(latest.requestDate)
    const note = (state: 'waiting' | 'unsure') => keepOpen(buyer, id, { shopId: buyer, product: id, state, at: Date.now(), since })
    if (before?.state !== 'waiting') await note('unsure')
    // Nothing that ends without money moving leaves a note of its own.
    const nothing = () => keepOpen(buyer, id, before)
    const unsure = () => { throw new StoreError('unsure') }
    await switching
    await still(buyer).then(() => { if (givenUp) throw new Error('store: an earlier switch still runs') })
      .catch(async (error) => { await nothing(); throw error })
    try {
      const { customerInfo } = await within(LIMITS.buy, Purchases.purchasePackage(chosen))
      const record = recordOf(customerInfo)
      // Paid, and the entitlement is not there: not a "nothing was charged".
      if (record?.status !== 'on') return unsure()
      // Set to another account under the sheet, the SDK may have posted it there: the note stays.
      if ((await holder()) !== buyer) return unsure()
      await keepOpen(buyer, id, null)
      await settle(buyer, customerInfo)
      await still(buyer)
      return { outcome: 'bought', record }
    } catch (error) {
      const code = codeOf(error)
      if (code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) await note('waiting')
      // The account on the page is another one now: it is told nothing of this purchase but that.
      if (who() !== buyer) {
        if (code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) await nothing()
        return unsure()
      }
      if (code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return { outcome: 'waiting' }
      if (code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) { await nothing(); return { outcome: 'cancelled' } }
      if (code === PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR) { await nothing(); return { outcome: 'owned' } }
      if (code === PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR) { await nothing(); throw new StoreError('elsewhere') }
      if (code && REFUSED.includes(code)) { await nothing(); throw error }
      return unsure()
    }
  }

  return {
    needsAccount: true,
    listen: (next) => { heard = next },
    open: async () => (await openPurchases()).filter(standing),
    current,
    products: () => call(LIMITS.prices, async () => {
      const found = await packages()
      const trialDays = await trialOf(found.get(WITH_TRIAL)?.product.introPrice)
      return IDS.map((id): Product => {
        const price = found.get(id)?.product.priceString
        if (!price) throw new Error(`store: no price for ${id}`)
        return { id, price, ...(id === WITH_TRIAL && trialDays ? { trialDays } : null) }
      })
    }),
    buy: async (id, told = {}) => {
      // One sheet at a time, whoever asks.
      if (buying) return { outcome: 'cancelled' }
      buying = true
      try {
        return await purchase(id, told)
      } finally {
        buying = false
      }
    },
    restore: () => call(LIMITS.restore, async () => known(await restore())),
    manage: () => call(LIMITS.prices, async () => {
      const kept = await Purchases.getCustomerInfo().catch(() => null)
      const other = kept && storeElsewhere(recordOf(kept))
      if (other) {
        // This phone's own sheet would not show it.
        const held = Object.values(kept.subscriptionsByProductIdentifier).find((sub) => STORES[sub.store] === other && sub.isActive)
        const page = held?.managementURL ?? kept.managementURL
        if (!page) throw new Error('store: no page for the subscription')
        await Linking.openURL(page)
        return
      }
      try {
        await Purchases.showManageSubscriptions()
      } catch (error) {
        // The sheet is iOS's, not Android's and not in Expo Go: the store's web page for it, where there is one.
        const url = (await Purchases.getCustomerInfo()).managementURL
        if (!url) throw error
        await Linking.openURL(url)
      }
    }),
  }
}
