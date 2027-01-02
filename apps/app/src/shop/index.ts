// The shop as the app sees it: which store answers, the last answer kept on the phone, and the
// rules of packages/shared/src/pro/access.ts applied to both.
import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { access, free, mayMakeRoutine, offered, PHONE_OWNER, type Access, type Free, type FreeLimits, type Grant, type ProRecord, type ServerStore } from '@lyftr/shared'
import { DEMO_URL } from '../lib/demo'
import { client, hostedUrl, useAuthStore, useServerInfo, useServerStore } from '../lib/lyftr'
import { phoneAccount } from '../lib/phoneAccount'
import { askClosed, askClosedAgain, useClosed } from './closed'
import { storeKey } from './keys'
import type { OpenPurchase } from './openPurchase'
import type { Product, Shop } from './shop'
import { loadTrySettings, useTrySettings } from './trySettings'

export type { Product, ProductId, Purchase, Shop } from './shop'
export { StoreError } from './shop'

// With a key (keys.ts) the real store: it sells to a hosted account. Which builds have one: store.ts and its
// twins. Without one the pretend store in development, and in a release build no shop at all: nothing of Pro
// is offered. Metro folds __DEV__ to false there and leaves that require out.
const key = storeKey()
// A server of one's own is known by its address alone, never by an answer or by the lack of one: not the
// phone (the hosted account), not our service or demo typed in by hand. A browser's own server has no
// address; on a phone none means that it is not known yet.
const hostOf = (url: string) => url.replace(/^https?:\/\//, '')
const OURS = [PHONE_OWNER.server_url, DEMO_URL, hostedUrl].filter(Boolean).map((url) => hostOf(url))
const ownAddress = ({ serverUrl, demo }: Pick<ServerStore, 'serverUrl'> & Partial<Pick<ServerStore, 'demo'>>): boolean =>
  !demo && !OURS.includes(hostOf(serverUrl)) && (serverUrl !== '' || Platform.OS === 'web')
// The try page is in no release build, and nothing it left behind opens anything there.
const onOwnServer = () => ownAddress(useServerStore.getState()) || (__DEV__ && useTrySettings.getState().ownServer)
/** Whether every part of Pro is there and nothing is sold: also where the try page says so. */
export const useOwnServer = (): boolean => {
  const tried = useTrySettings((s) => s.ownServer)
  const own = useServerStore(ownAddress)
  return own || (__DEV__ && tried)
}

// Nobody signed out or on a server of one's own, and nobody whose session has ended or whose account is gone.
const signedIn = () => (shopOwner() && phoneAccount?.use.getState().session === 'in' ? shopIdNow() ?? null : null)
const real: Shop | null = key
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? (require('./store') as typeof import('./store')).revenueCat({ apiKey: key, who: signedIn })
  : null
export const shop: Shop | null = real ?? (__DEV__
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? (require('./fake') as typeof import('./fake')).fakeShop
  : null)

// Whether there is a shop for who is signed in.
const open = (shopId: string | undefined, own = onOwnServer()) => !!shop && !own && (!shop.needsAccount || !!shopId)

interface ShopState {
  owner: string | null
  kept: ProRecord | null
  /** A purchase waits for approval; the store's answer does not say so. */
  waiting: boolean
}

export const useShop = create<ShopState>(() => ({ owner: null, kept: null, waiting: false }))

const keyOf = (owner: string) => `lyftr_pro:${owner}`

// What the hosted service said with the account's last session. Only for who uses the app on the phone:
// a server of one's own says nothing, so nothing is limited there.
const grantAt = (serverUrl: string, grant: Grant | null | undefined) => (serverUrl === PHONE_OWNER.server_url ? grant ?? null : null)
const grantNow = () => grantAt(useServerStore.getState().serverUrl, phoneAccount?.use.getState().grant)
const useNoGrant = (): Grant | null => null
const useAccountGrant = phoneAccount ? () => phoneAccount!.use((s) => s.grant) : useNoGrant

const useNoSession = (): string | null => null
const useAccountSession = phoneAccount ? () => phoneAccount!.use((s) => s.session) : useNoSession

const closedNow = (): boolean => useTrySettings.getState().closed ?? useClosed.getState().closed
function useShopClosed(): boolean {
  const tried = useTrySettings((s) => s.closed)
  const said = useClosed((s) => s.closed)
  return tried ?? said
}

/** Asks the service, also as the Pro page opens. Never from a server of one's own: that phone has nothing to do with it. */
export const askShopClosed = async (): Promise<void> => { if (!onOwnServer()) await askClosed() }

/** The try page's limits where it has set some, else the service's. None while nobody can buy more. */
const NO_LIMITS: FreeLimits = {}
const limitsFrom = (tried: FreeLimits | null | undefined, grant: Grant | null) => (tried !== undefined ? tried : grant?.free_limits) ?? NO_LIMITS
export const sentLimits = (): FreeLimits =>
  (onOwnServer() || closedNow() ? NO_LIMITS : limitsFrom(useTrySettings.getState().limits, grantNow()))

/** What the service says is free without Pro, also for who has it: for what is written of it. */
export function useSentLimits(): FreeLimits {
  const tried = useTrySettings((s) => s.limits)
  const serverUrl = useServerStore((s) => s.serverUrl)
  const limits = limitsFrom(tried, grantAt(serverUrl, useAccountGrant()))
  const closed = useShopClosed()
  return useOwnServer() || closed ? NO_LIMITS : limits
}

/** Who is signed in, and to which server. */
export const shopOwner = (): string | null => {
  const user = useAuthStore.getState().user
  return user ? `${user.id}@${useServerStore.getState().serverUrl}` : null
}

// Whose purchases these are: the hosted account's shop_id. On a server of one's own there is nobody.
const shopIdNow = (): string | undefined => (onOwnServer() ? undefined : grantNow()?.shop_id)
const buyer = (): string | null => {
  const owner = shopOwner()
  return owner && !onOwnServer() ? shopIdNow() ?? owner : null
}

/** Whose Pro this is: the same after a sign-out, and on another phone. */
export const shopAccount = buyer

let loading: { owner: string; done: Promise<void> } | null = null

// Another account's answer is never shown: the state empties before its own is read.
function load(owner: string): Promise<void> {
  if (loading?.owner !== owner || useShop.getState().owner !== owner) {
    useShop.setState({ owner, kept: null, waiting: false })
    loading = {
      owner,
      done: AsyncStorage.getItem(keyOf(owner)).then((raw) => {
        if (!raw || useShop.getState().owner !== owner) return
        const { kept, waiting } = JSON.parse(raw) as Partial<ShopState>
        useShop.setState({ kept: kept ?? null, waiting: !!waiting })
      }).catch(() => {}),
    }
  }
  return loading.done
}

function keep(patch: Partial<Pick<ShopState, 'kept' | 'waiting'>>): void {
  useShop.setState(patch)
  const { owner, kept, waiting } = useShop.getState()
  if (owner) void AsyncStorage.setItem(keyOf(owner), JSON.stringify({ kept, waiting })).catch(() => {})
}

/** The store said this. */
export const answered = (record: ProRecord) => {
  // A trial is had once: the next prices say so, and until they come nobody is promised a second.
  const { products } = usePrices.getState()
  if (record.status === 'on' && products?.some((p) => p.trialDays)) usePrices.setState({ products: products.map(({ id, price }) => ({ id, price })) })
  return keep({ kept: record, ...(record.status === 'on' ? { waiting: false } : null) })
}
export const setWaiting = (waiting: boolean) => keep({ waiting })

/** Asks the store again. Without an answer the kept one stands. */
export async function refreshShop(): Promise<void> {
  const owner = buyer()
  if (!shop || !owner || !open(shopIdNow())) return
  await load(owner)
  try {
    const record = await shop.current()
    if (useShop.getState().owner === owner) answered(record)
  } catch {
    // An error or no answer is never a "no".
  }
  // Where the store notes what is open, that says what still waits: a declined request ends.
  if (shop.open && useShop.getState().owner === owner) setWaiting((await openPurchasesHere()).some((note) => note.state === 'waiting'))
}

// The last prices, so that the Pro page opens with them. In memory only, and only for who they were
// asked for: another account can be of another country.
interface Prices { owner: string | null; products: Product[] | null }
export const usePrices = create<Prices>(() => ({ owner: null, products: null }))
let asking: { owner: string; early: boolean; done: Promise<void> } | null = null

function dropPrices(): void {
  asking = null
  if (usePrices.getState().owner) usePrices.setState({ owner: null, products: null })
}

/** Asks the store for its prices, and keeps them. Rejects as the store does; the last ones then stand. */
export function askPrices(early = false): Promise<void> {
  const owner = buyer()
  if (!shop || !owner || !open(shopIdNow()) || closedNow()) return Promise.reject(new Error('store: nobody to sell to'))
  if (asking?.owner === owner) {
    // What was asked ahead of the page and failed was asked for nobody: the page asks once more.
    return asking.early && !early ? asking.done.catch(() => askPrices()) : asking.done
  }
  const mine = {
    owner,
    early,
    done: shop.products().then((products) => {
      if (asking !== mine || buyer() !== owner) return
      const { owner: of, products: had } = usePrices.getState()
      if (of !== owner || JSON.stringify(had) !== JSON.stringify(products)) usePrices.setState({ owner, products })
    }).finally(() => { if (asking === mine) asking = null }),
  }
  asking = mine
  return mine.done
}

/** Ahead of the Pro page, where it can be opened next. Says nothing of a failure. */
export function warmPrices(): void {
  const { owner, products } = usePrices.getState()
  if (!products || owner !== buyer()) askPrices(true).catch(() => {})
}

/**
 * Whether Pro can be bought here now, by an account that has not got it: the store has answered, with
 * its prices. Never on a server of one's own. An answer that does not come rejects or is a no.
 */
export async function proForSale(): Promise<boolean> {
  await Promise.all([loadTrySettings(), askShopClosed()])
  const owner = buyer()
  if (!shop || !owner || closedNow() || !open(shopIdNow())) return false
  await load(owner)
  const [record] = await Promise.all([shop.current(), askPrices()])
  if (useShop.getState().owner !== owner || buyer() !== owner || closedNow()) return false
  answered(record)
  return record.status !== 'on' && !!usePrices.getState().products?.length && !useShop.getState().waiting && !(await openPurchasesHere()).length
}

/** The signed-in account's purchases that are not over. */
export async function openPurchasesHere(): Promise<OpenPurchase[]> {
  const notes = await shop?.open?.().catch(() => [])
  return (notes ?? []).filter((note) => note.shopId === shopIdNow())
}

// Kept only for who it is about.
shop?.listen?.((shopId, record) => {
  if (buyer() !== shopId) return
  void load(shopId).then(() => { if (useShop.getState().owner === shopId) answered(record) })
})

/** As if the store had never been asked. */
export async function forgetShop(): Promise<void> {
  const owner = buyer()
  if (!owner) return
  await load(owner)
  keep({ kept: null, waiting: false })
}

// The founder's test build (testflight profile): goal plans open, with nothing to buy.
const unlocked = () => process.env.EXPO_PUBLIC_TRY_GOALS === '1'

export function useAccess(): Access & { waiting: boolean } {
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  const own = useOwnServer()
  // A demo anywhere is a demo. No answer is not one: a server out of reach takes nothing away.
  const shows = useServerInfo()?.demo_mode === true
  const kept = useShop((s) => s.kept)
  const owner = useShop((s) => s.owner)
  const waiting = useShop((s) => s.waiting)
  const granted = grantAt(serverUrl, useAccountGrant())?.shop_id
  const mine = userId && !own ? granted ?? `${userId}@${serverUrl}` : null
  const session = useAccountSession()
  useEffect(() => {
    if (usePrices.getState().owner !== mine) dropPrices()
    void loadTrySettings().then(refreshShop)
  }, [mine, session])
  const sold = !!mine && open(granted, own)
  const closed = useShopClosed()
  return {
    ...access({ own: own && !shows && !!userId, sold, closed, unlocked: !!userId && unlocked(), kept: owner === mine ? kept : null }),
    waiting: sold && owner === mine && waiting,
  }
}

/** The store's last prices for who is signed in, or null. */
export function useKnownPrices(): Product[] | null {
  const { owner, products } = usePrices()
  useAccountGrant() // the account's id can come later than the page
  return owner !== null && owner === buyer() ? products : null
}

/** Whether anything of Pro is shown here. */
export const useProShown = (): boolean => offered(useAccess())

/**
 * Starts the store once a hosted account is signed in, wherever the app is: a purchase that was
 * waiting can be approved at any time.
 */
export function useShopStart(): void {
  useAccess()
  const signedIn = useAuthStore((s) => !!s.user)
  useEffect(() => {
    if (!shop || !signedIn) return
    const ask = () => { if (!onOwnServer()) askClosedAgain() }
    ask()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') ask() })
    return () => sub.remove()
  }, [signedIn])
  // A closed shop gives no shop_id, and without one there is none to buy with. An account from then would
  // get it with its next session, up to a day later: so it is asked for once each time the shop says it is open.
  const openAt = useClosed((s) => s.openAt)
  const session = useAccountSession()
  const lacksId = !useAccountGrant()?.shop_id
  const own = useOwnServer()
  useEffect(() => {
    if (shop?.needsAccount && signedIn && !own && openAt && session === 'in' && lacksId) void phoneAccount?.askGrant()
  }, [signedIn, own, openAt, session, lacksId])
}

/** Whether the last answer says this account is not Pro and there is such a limit. Only then is there anything to ask. */
export function limitMayApply(what: 'programs' | 'exercises'): boolean {
  const { owner, kept } = useShop.getState()
  return open(shopIdNow()) && owner === buyer() && sentLimits()[what] != null && !!kept && kept.status !== 'on'
}

// The store's answer, asked anew where there is such a limit; null where there is none.
async function askLimit(what: 'programs' | 'exercises'): Promise<Access | null> {
  if (!shopOwner() || !open(shopIdNow())) return null
  await loadTrySettings()
  if (sentLimits()[what] == null) return null
  await refreshShop()
  return access({ sold: true, kept: useShop.getState().kept })
}

/** Asked where an exercise is made by hand. Never by an import, a restore or a sync. */
export async function mayMakeNewExercise(): Promise<boolean> {
  const now = await askLimit('exercises')
  if (now?.pro !== false) return true
  const limits = sentLimits()
  const own = await client.exerciseAPI.list({ mine: true, limit: limits.exercises }).then((r) => (r ?? []).filter((e) => e.is_custom).length, () => null)
  return free(now, limits).left('exercises', own) !== 0
}

/** Asked where a routine is made by hand: New program, and Copy. `starter`: a generated plan is meant. */
export async function mayMakeNewRoutine(starter?: boolean): Promise<boolean> {
  const now = await askLimit('programs')
  if (now?.pro !== false) return true
  const routines = await client.programAPI.list({ limit: 100 }).then((r) => r ?? [], () => null)
  return mayMakeRoutine({ access: now, limit: sentLimits().programs, routines, starter })
}
