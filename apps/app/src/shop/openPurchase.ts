// Purchases that are not over: waiting for somebody's approval, or sent to the store with no sure
// answer. The store's library posts whatever it finds unfinished under whichever account it is set to,
// so while one is open it is not switched to another (revenuecat.ts). One per account and product,
// kept across starts.
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { ProductId } from './shop'

export interface OpenPurchase {
  shopId: string
  product: ProductId
  state: 'waiting' | 'unsure'
  /** The phone's time when it was made: how long it holds goes by this. */
  at: number
  /** The store's own time of its last answer before it: an answer says something of it only if newer. */
  since: number
}

/** How long one is held for where nothing ends it, so that a declined request holds nobody for ever. */
export const OPEN_FOR_MS = { waiting: 3 * 24 * 3600_000, unsure: 24 * 3600_000 }

const KEY = 'lyftr_pro_open'

export const standing = (note: OpenPurchase): boolean => Date.now() - note.at <= OPEN_FOR_MS[note.state]

const isNote = (n: Partial<OpenPurchase> | null): n is OpenPurchase =>
  !!n && typeof n.shopId === 'string' && typeof n.product === 'string' && typeof n.at === 'number' && typeof n.since === 'number' && (n.state === 'waiting' || n.state === 'unsure')

const write = (notes: OpenPurchase[]) => AsyncStorage.setItem(KEY, JSON.stringify(notes))

/**
 * Every note, one whose time is up among them: only a fresh answer of the store removes that one. A
 * note from the future (the clock was set back) counts as made now, and what cannot be read is removed.
 */
export async function openPurchases(): Promise<OpenPurchase[]> {
  const raw = await AsyncStorage.getItem(KEY)
  if (!raw) return []
  let kept: unknown
  try { kept = JSON.parse(raw) } catch { kept = null }
  const now = Date.now()
  const notes = (Array.isArray(kept) ? kept : []).filter(isNote).map((n) => (n.at > now ? { ...n, at: now } : n))
  if (JSON.stringify(notes) !== raw) await write(notes)
  return notes
}

/** Removes the notes that `over` picks. */
export async function dropOpen(over: (note: OpenPurchase) => boolean): Promise<void> {
  const notes = await openPurchases()
  const left = notes.filter((n) => !over(n))
  if (left.length !== notes.length) await write(left)
}

/** Writes the note of this account and product, or removes it. */
export async function keepOpen(shopId: string, product: ProductId, note: OpenPurchase | null): Promise<void> {
  const others = (await openPurchases()).filter((n) => n.shopId !== shopId || n.product !== product)
  await write(note ? [...others, note] : others)
}
