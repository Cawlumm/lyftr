// A pretend store for the try page: no money moves. Loaded only under __DEV__ (shop/index.ts).
import { Alert } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { addDays, i18n, todayStr, type ProPlan, type ProRecord } from '@lyftr/shared'
import { shopAccount } from '.'
import type { Product, ProductId, Shop } from './shop'

export type FakeNext = 'succeed' | 'fail' | 'cancel' | 'waiting' | 'silent'

interface FakeState {
  /** What the store does with the next call. 'silent' leaves every call unanswered. */
  next: FakeNext
  /** What the store holds for this buyer. */
  holds: ProRecord
  restoreFinds: boolean
  /** A purchase waiting for approval. */
  pending: ProPlan | null
  /** The store says this person can have the free week of the yearly plan. */
  trial: boolean
}

const START: FakeState = { next: 'succeed', holds: { status: 'none' }, restoreFinds: false, pending: null, trial: true }
const KEY = 'lyftr_try_store'
/** How long the pretend store takes. */
export const FAKE_DELAY = { ms: 700 }

export const useFakeStore = create<FakeState>(() => START)

// Each account has its own, as in the real store: another one begins with nothing bought.
const keyOf = (who: string | null) => `${KEY}:${who ?? ''}`
let read: { who: string | null; done: Promise<void> } | null = null
export function loadFake(): Promise<void> {
  const who = shopAccount()
  if (read?.who === who) return read.done
  if (read) useFakeStore.setState(START)
  const mine = {
    who,
    done: AsyncStorage.getItem(keyOf(who))
      .then((raw) => { if (raw && read === mine) useFakeStore.setState({ ...START, ...(JSON.parse(raw) as Partial<FakeState>) }) })
      .catch(() => {}),
  }
  read = mine
  return mine.done
}

export async function setFake(patch: Partial<FakeState>): Promise<void> {
  await loadFake()
  useFakeStore.setState(patch)
  await AsyncStorage.setItem(keyOf(shopAccount()), JSON.stringify(useFakeStore.getState())).catch(() => {})
}

export const resetFake = () => setFake(START)

const TRIAL_DAYS = 7

/** What a purchase of each kind looks like from today. */
export const fakeRecord = (plan: ProPlan): ProRecord =>
  ({ status: 'on', plan, ...(plan === 'once' ? { until: null } : { until: addDays(todayStr(), plan === 'yearly' ? 365 : 30), renews: true }) })

/** The free week, as it runs or after it was cancelled. */
export const fakeTrial = (trial: 'runs' | 'cancelled'): ProRecord => ({ status: 'on', plan: 'yearly', until: addDays(todayStr(), TRIAL_DAYS), trial })

export const fakeEnded = (): ProRecord => ({ status: 'ended', until: addDays(todayStr(), -1) })

const bought = (plan: ProPlan) => (plan === 'yearly' && useFakeStore.getState().trial ? fakeTrial('runs') : fakeRecord(plan))

/** The approval a waiting purchase was waiting for. */
export async function approveFake(): Promise<void> {
  await loadFake()
  const { pending } = useFakeStore.getState()
  if (pending) await setFake({ holds: bought(pending), pending: null, ...(pending === 'yearly' && { trial: false }) })
}

const PLAN: Record<ProductId, ProPlan> = { pro_yearly: 'yearly', pro_monthly: 'monthly', pro_once: 'once' }
const PRODUCTS: Product[] = [
  { id: 'pro_yearly', price: '$29.99' },
  { id: 'pro_monthly', price: '$4.99' },
  { id: 'pro_once', price: '$74.99' },
]

async function answered(): Promise<FakeState> {
  await loadFake()
  await new Promise((done) => setTimeout(done, FAKE_DELAY.ms))
  const state = useFakeStore.getState()
  if (state.next === 'silent') throw new Error('store: no answer')
  return state
}

export const fakeShop: Shop = {
  needsAccount: false,
  products: async () => { const { trial } = await answered(); return PRODUCTS.map((p) => (trial && p.id === 'pro_yearly' ? { ...p, trialDays: TRIAL_DAYS } : p)) },
  current: async () => (await answered()).holds,
  buy: async (id) => {
    const { next } = await answered()
    if (next === 'fail') throw new Error('store: the purchase failed')
    if (next === 'cancel') return { outcome: 'cancelled' }
    if (next === 'waiting') {
      await setFake({ pending: PLAN[id] })
      return { outcome: 'waiting' }
    }
    const record = bought(PLAN[id])
    await setFake({ holds: record, pending: null, ...(record.status === 'on' && record.trial && { trial: false }) })
    return { outcome: 'bought', record }
  },
  restore: async () => {
    const { next, restoreFinds, holds } = await answered()
    if (next === 'fail') throw new Error('store: the restore failed')
    if (restoreFinds && holds.status !== 'on') await setFake({ holds: fakeRecord('yearly') })
    return useFakeStore.getState().holds
  },
  manage: async () => { Alert.alert(i18n.t('try.manageNote')) },
}
