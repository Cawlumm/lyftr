import { Platform } from 'react-native'
import type { ProRecord, ProStore } from '@lyftr/shared'
import type { OpenPurchase } from './openPurchase'

// All the app asks of a store: RevenueCat (revenuecat.ts) or the pretend one (fake.ts).

/** The store this phone buys in. */
export const storeHere = (): ProStore => (Platform.OS === 'android' ? 'google' : 'apple')

/** The other phone's store, where that one holds the subscription: only there can it be changed or ended. */
export const storeElsewhere = (record: ProRecord | null): ProStore | null =>
  (record?.status === 'on' && record.store && record.store !== storeHere() ? record.store : null)

export type ProductId = 'pro_yearly' | 'pro_monthly' | 'pro_once'

export interface Product {
  id: ProductId
  /** As the store writes it, in the buyer's own currency. */
  price: string
  /** So many days free before the first payment: only where the store says this person can have them. */
  trialDays?: number
}

export type Purchase =
  | { outcome: 'bought'; record: ProRecord }
  /** Waits for somebody's approval (Ask to Buy). */
  | { outcome: 'waiting' }
  | { outcome: 'cancelled' }
  /** No sheet was opened: another purchase waits, and buying beside it can mean paying twice. */
  | { outcome: 'alreadyWaiting' }
  /** The store says this person has it already. Without the record, a restore brings it here. */
  | { outcome: 'owned'; record?: ProRecord }

/** What the person was shown and chose. */
export interface Told {
  /** They were told that a waiting purchase may be paid too. */
  again?: boolean
  /** They chose "once" beside their subscription. Without it nobody with Pro is sold anything. */
  instead?: boolean
}

/**
 * Why a call did not end the ordinary way. 'unsure': money may have moved. 'elsewhere': another account
 * holds the purchase. 'held': another account on this phone has one still open. A `buy` that rejects
 * with anything else surely charged nothing.
 */
export class StoreError extends Error {
  constructor(readonly why: 'unsure' | 'elsewhere' | 'held') {
    super(`store: ${why}`)
    this.name = 'StoreError'
  }
}

/** Every call rejects when the store fails or gives no answer. */
export interface Shop {
  /** The real store sells to a hosted account with a shop_id only; the pretend one to whoever is signed in. */
  needsAccount: boolean
  products(): Promise<Product[]>
  current(): Promise<ProRecord>
  buy(id: ProductId, told?: Told): Promise<Purchase>
  restore(): Promise<ProRecord>
  /** The store's own page for a subscription. */
  manage(): Promise<void>
  /** What the store says without being asked: an approval that came, a renewal, a late purchase. */
  listen?(heard: (shopId: string, record: ProRecord) => void): void
  /** The phone's purchases that are not over, whoever's they are. */
  open?(): Promise<OpenPurchase[]>
}
