// The one place that answers "is Pro" and "may this person make another routine".
// An error or no answer is never a "no": the last known answer holds.

import { MAP_SPANS, type FreeLimits, type MapSpan } from '../types'

export type ProPlan = 'yearly' | 'monthly' | 'once'

/** Who takes the money for a subscription. */
export type ProStore = 'apple' | 'google'

/** What the store said about this account the last time it said anything. */
export type ProRecord =
  // `until` is a calendar day: the renewal or end day of a subscription. Null for bought once.
  // `renews`: bought once while a subscription still runs and will be billed again.
  // `trial`: until then it is free. 'runs' is paid from that day on, 'cancelled' ends on it.
  // `store`: who holds the subscription, where that is known. Pro follows the account to the other phone.
  | { status: 'on'; plan: ProPlan; until: string | null; renews?: boolean; trial?: 'runs' | 'cancelled'; store?: ProStore }
  | { status: 'ended'; until: string | null }
  | { status: 'none' }

export interface Access {
  /** Whether there is a shop to show at all: prices, the Pro page, the Settings row. */
  shop: boolean
  /** Null: the store has never answered for this account. */
  pro: boolean | null
  record: ProRecord | null
  /** The shop is closed for now: nothing is sold or offered. What was bought or begun goes on. */
  closed?: true
}

export function access({ own, sold, closed, unlocked, answer, kept }: {
  /** Signed in to a server of one's own: every part is there and nothing is sold. */
  own?: boolean
  /** A store here sells Pro to this person. */
  sold: boolean
  /** The service has closed its shop. */
  closed?: boolean
  /** A test build that opens Pro with nothing to buy (EXPO_PUBLIC_TRY_GOALS). */
  unlocked?: boolean
  /** The store's answer now; left out or null when it gave an error or none. */
  answer?: ProRecord | null
  /** The last answer kept on the phone. */
  kept: ProRecord | null
}): Access {
  if (own) return { shop: false, pro: true, record: null }
  // Elsewhere, where Pro cannot be bought it is not offered, and never given away.
  if (!sold) return { shop: false, pro: !!unlocked, record: null }
  const record = answer ?? kept
  if (closed) return record?.status === 'on' ? { shop: true, pro: true, record, closed } : { shop: false, pro: null, record, closed }
  return { shop: true, pro: record ? record.status === 'on' : null, record }
}

/** Whether anything of Pro is shown. */
export const offered = (a: Pick<Access, 'shop' | 'pro'>): boolean => a.shop || a.pro === true

/** Whether a part of Pro is there for this person. `begun`: they already use it, which a closed shop does not end. */
export const goesOn = (a: Pick<Access, 'shop' | 'pro' | 'closed'>, begun: boolean): boolean => offered(a) || (!!a.closed && begun)

/** What a number in `FreeLimits` counts. */
export type Counted = 'programs' | 'exercises' | 'scans_a_day' | 'suggestions' | 'changed_weeks'

export interface Free {
  /** How many of it are left; null is no limit, as where what was used could not be read. */
  left: (what: Counted, used: number | null) => number | null
  /** Whether a chart may look back so many months; null is all of them. */
  reaches: (months: number | null) => boolean
  /** Whether the muscle map may show so long a stretch. */
  maps: (span: MapSpan) => boolean
}

/**
 * The one place where the free limits are compared with anything. `sent` are the service's own numbers
 * (Grant.free_limits); the app has none. They hold only where Pro is sold and the store has said that this
 * person has not got it: not on a server of one's own, without a shop, in a closed one, or before an
 * answer. Nothing a person already made is locked by them: they stop one more from being added or taken,
 * or a longer look back from being drawn.
 */
export function free(a: Pick<Access, 'shop' | 'pro'>, sent: FreeLimits | null | undefined): Free {
  const limits = a.shop && a.pro === false ? sent ?? {} : {}
  return {
    left: (what, used) => (limits[what] == null || used === null ? null : Math.max(0, limits[what] - used)),
    reaches: (months) => limits.chart_months == null || (months !== null && months <= limits.chart_months),
    maps: (span) => !limits.muscle_map || MAP_SPANS.indexOf(span) <= MAP_SPANS.indexOf(limits.muscle_map),
  }
}

/**
 * How many routines count against the limit. One live plan with the starter mark is free of the count,
 * the oldest one; every further one is a routine of the person's own.
 */
export const countedRoutines = (routines: readonly { starter?: boolean }[]): number =>
  routines.length - (routines.some((r) => r.starter) ? 1 : 0)

/**
 * Asked only when a new routine is made and at Copy. Never for sync, import, restore, undo or
 * onboarding, and nothing that exists is ever hidden, locked or removed by it.
 */
export function mayMakeRoutine({ access, limit, routines, starter }: {
  access: Pick<Access, 'pro'>
  /** No limit when left out or null. */
  limit?: number | null
  /** The live routines; null when they could not be read. */
  routines: readonly { starter?: boolean }[] | null
  /** What is about to be made is a generated plan. */
  starter?: boolean
}): boolean {
  if (limit == null || access.pro !== false || !routines) return true
  // With no starter plan there, the next generated plan is the free one.
  if (starter && !routines.some((r) => r.starter)) return true
  return countedRoutines(routines) < limit
}
