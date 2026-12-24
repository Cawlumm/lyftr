// The phone's own way to the outside food database: one request at a time, within its limits, and
// every call settles. `fetch` and `now` are given, so nothing here reaches out in a test.
//
// Only what was typed or scanned is sent, with the app's name and version. No search as a person
// types: the screen asks on the search key or the button.

import './marker'
import { phoneError } from '../backend'
import type { FoodSearchResult } from '../types'
import { trimSpace } from './goText'
import type { Refusal } from './limits'
import {
  barcodeRefusal, baseLanguage, keptProduct, productAnswer, productUrl, searchAnswer, searchRefusal, searchUrl, userAgent,
} from './foodOutside'

export const TIMEOUT_MS = 8000
export const SEARCHES_PER_MINUTE = 10
export const PRODUCTS_PER_MINUTE = 15
// A kept product older than this is asked for again; without an answer the kept one still serves.
const KEPT_FRESH_MS = 30 * 24 * 60 * 60 * 1000
export const KEPT_MAX = 500

/** The `kept` table: products read before. It may be thrown away. */
export interface Kept {
  get(key: string): Promise<{ body: string; at: string } | null | undefined>
  put(key: string, body: string, at: string): Promise<unknown>
  /** Drops all but the newest `keep` rows, by `at`. */
  prune(keep: number): Promise<unknown>
}

export type FetchLike = (url: string, init: {
  headers: Record<string, string>
  credentials: 'omit'
  signal: AbortSignal
}) => Promise<{ status: number; text(): Promise<string> }>

export interface FoodFetchOptions {
  fetch: FetchLike
  /** Milliseconds, as Date.now. */
  now: () => number
  /** The app's version. */
  version: string
  kept: Kept
}

const fail = ({ status, code }: Refusal) => phoneError(status, code)
const refused = <T extends object>(answer: T | Refusal): answer is Refusal => 'code' in answer

// Settles with `work`, or with the time-out once `signal` aborts, whatever `work` does then.
function within<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const late = () => reject(fail({ status: 503, code: 'FOOD_DATABASE_TIMEOUT' }))
    if (signal.aborted) return late()
    signal.addEventListener('abort', late)
    work().then(resolve, reject).finally(() => signal.removeEventListener('abort', late))
  })
}

// Each call has one time limit, its wait for the request before it and a second try included.
async function limited<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    return await run(abort.signal)
  } finally {
    clearTimeout(timer)
  }
}

export function createFoodFetch({ fetch, now, version, kept }: FoodFetchOptions) {
  let last: Promise<unknown> = Promise.resolve()
  const sent = { search: [] as number[], product: [] as number[] }

  // Counts one more request of the kind when it fits into the last minute, and answers 0; else the
  // seconds until there is room. A clock set back makes the earlier ones count for nothing.
  const take = (kind: keyof typeof sent, max: number): number => {
    const at = now()
    sent[kind] = sent[kind].filter((t) => t <= at && at - t < 60_000)
    if (sent[kind].length >= max) return Math.ceil((sent[kind][0] + 60_000 - at) / 1000)
    sent[kind].push(at)
    return 0
  }

  // As a server's Retry-After, so the message says how long with the same words.
  const full = (seconds: number) => {
    const err = fail({ status: 429, code: 'RATE_LIMITED' })
    Object.assign(err.response, { headers: { 'retry-after': String(seconds) } })
    return err
  }

  // Requests go one after another. One that ran out of time while waiting is never sent, nor counted.
  const send = (kind: keyof typeof sent, max: number, url: string, signal: AbortSignal) => {
    const before = last
    const mine = within(signal, async () => {
      await before
      if (signal.aborted) throw fail({ status: 503, code: 'FOOD_DATABASE_TIMEOUT' })
      const wait = take(kind, max)
      if (wait) throw full(wait)
      return within(signal, async () => {
        try {
          const res = await fetch(url, { headers: { 'User-Agent': userAgent(version) }, credentials: 'omit', signal })
          return { status: res.status, body: await res.text() }
        } catch {
          throw fail({ status: 503, code: 'FOOD_DATABASE_UNREACHABLE' })
        }
      })
    })
    // The next one waits for this one, and for the one before it if this one gave up first.
    // Nothing of either answer is held on to: a chain of results would never be freed.
    last = Promise.allSettled([before, mine]).then(() => undefined)
    return mine
  }

  const searchOnce = async (q: string, lang: string, limit: number | undefined, signal: AbortSignal) => {
    const res = await send('search', SEARCHES_PER_MINUTE, searchUrl(q, lang, limit), signal)
    const answer = searchAnswer(res.status, res.body, lang)
    if (refused(answer)) throw fail(answer)
    return answer
  }

  /** foodAPI.search. Nothing found for several words is asked once more without the last one. */
  const search = (q: string, lang: string, limit?: number): Promise<FoodSearchResult[]> => limited(async (signal) => {
    const no = searchRefusal(q)
    if (no) throw fail(no)
    const found = await searchOnce(q, lang, limit, signal)
    const words = trimSpace(q).split(/\s+/)
    if (found.length || words.length < 2) return found
    // The second try is extra: if it cannot be made, the answer is the first one's nothing.
    return searchOnce(words.slice(0, -1).join(' '), lang, limit, signal).catch(() => found)
  })

  // The kept answer is a help: a table that cannot be read or written never fails a lookup.
  const keptFood = async (key: string, lang: string) => {
    try {
      const row = await kept.get(key)
      if (!row) return null
      const food = productAnswer(200, row.body, lang)
      return refused(food) ? null : { food, fresh: now() - Date.parse(row.at) < KEPT_FRESH_MS }
    } catch {
      return null
    }
  }

  const lookUp = (code: string, lang: string): Promise<FoodSearchResult> => limited(async (signal) => {
    const no = barcodeRefusal(code)
    if (no) throw fail(no)
    // English and Spanish share an answer (productUrl); another language has its own.
    const key = lang === 'en' || lang === 'es' ? `product:${code}` : `product:${code}:${lang}`
    const held = await within(signal, () => keptFood(key, lang))
    if (held?.fresh) return held.food
    let res
    try {
      res = await send('product', PRODUCTS_PER_MINUTE, productUrl(code, lang), signal)
    } catch (err) {
      if (held) return held.food
      throw err
    }
    const answer = productAnswer(res.status, res.body, lang)
    if (refused(answer)) {
      // Gone from the database, or not to be had just now: what was read still serves.
      if (held) return held.food
      throw fail(answer)
    }
    // A product with no figures may get them any day, so it is asked for again.
    if (!answer.no_numbers) {
      void Promise.resolve()
        .then(() => kept.put(key, keptProduct(res.body), new Date(now()).toISOString()))
        .then(() => kept.prune(KEPT_MAX))
        .catch(() => {})
    }
    return answer
  })

  const asking = new Map<string, Promise<FoodSearchResult>>()

  /** foodAPI.barcode. A product read before is answered without asking, and a code scanned again
   *  while it is still being asked for waits for that answer. */
  const barcode = (code: string, locale: string): Promise<FoodSearchResult> => {
    const lang = baseLanguage(locale)
    const id = `${code}:${lang}`
    let mine = asking.get(id)
    if (!mine) {
      mine = lookUp(code, lang).finally(() => asking.delete(id))
      asking.set(id, mine)
    }
    return mine
  }

  return { search, barcode }
}
