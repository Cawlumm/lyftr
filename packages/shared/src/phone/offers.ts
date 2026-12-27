// Suggested targets as the phone keeps them. A workout that beats a target of its program holds the
// suggestion itself, so that finishing one writes nothing over what the person did to the program on
// another phone. A program is read with what its workouts suggest (suggestions.ts has the rule), and
// holds only that a suggestion was answered.
import './marker'
import type { ProgramSet } from '../types'
import type { WorkoutDoc } from './documents'
import type { ProgramDoc } from './programDoc'
import { progressedTarget } from './progressedTarget'
import { justAfter, type Doc } from './store'

type Suggested = Pick<ProgramSet, 'suggested_weight' | 'suggested_reps' | 'suggested_is_pr'>

export interface Offer {
  /** The uid of the program's set. */
  set: string
  at: string
  weight: number
  reps: number
  is_pr?: true
}

/** By the uid of the set, oldest first. */
export type Offers = ReadonlyMap<string, Offer[]>

/** The best and the last of the offers a person has answered, as far as their phone knew of them. */
type Answered = Pick<Offer, 'at' | 'weight' | 'reps'>

/** A set as a program document holds it. */
export type OfferedSet = ProgramSet & { uid: string; answered?: Answered }

/** Only the offers that can be read: a workout may come from another version of the app. */
export function soundOffers(v: unknown): Offer[] {
  const number = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  return (Array.isArray(v) ? v : []).filter((o) => !!o && typeof o.set === 'string' && !!o.set
    && typeof o.at === 'string' && !Number.isNaN(Date.parse(o.at)) && number(o.weight) && number(o.reps))
}

export function offersOf(workouts: readonly Doc<WorkoutDoc>[]): Offers {
  const out = new Map<string, Offer[]>()
  for (const { body } of workouts) {
    for (const offer of soundOffers(body.offers)) out.set(offer.set, [...(out.get(offer.set) ?? []), offer])
  }
  for (const list of out.values()) list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.weight - b.weight || a.reps - b.reps))
  return out
}

const near = (a = 0, b = 0) => Math.abs(a - b) < 0.01
const sameTarget = (a: ProgramSet, b: ProgramSet) => a.target_reps === b.target_reps && near(a.target_weight, b.target_weight)
  && near(a.target_duration, b.target_duration) && near(a.target_distance, b.target_distance)

/** A set with what waits for an answer, and without what only a document holds. An offer waits while it
 *  beats the target, whichever that was when it was earned, unless it was answered: one no better than
 *  what was answered, and no later. So a better one from a phone not heard yet still shows. */
export function withOffer({ uid, answered, ...set }: OfferedSet, offers: Offers): ProgramSet {
  let out: ProgramSet = set
  for (const offer of offers.get(uid) ?? []) {
    if (answered && offer.at <= answered.at && !progressedTarget(answered, offer).improved) continue
    const beaten = out.suggested_reps == null
      ? { weight: set.target_weight ?? 0, reps: set.target_reps ?? 0 }
      : { weight: out.suggested_weight ?? 0, reps: out.suggested_reps }
    if (!progressedTarget(beaten, offer).improved) continue
    out = { ...set, suggested_weight: offer.weight, suggested_reps: offer.reps, ...(offer.is_pr && { suggested_is_pr: true }) }
    if (!offer.is_pr) delete out.suggested_is_pr
  }
  return out
}

/** A set to store: a suggestion stays where it lies. Taken away by the change, or with another target,
 *  every one this phone knows of is answered. */
export function withoutOffer(set: ProgramSet, held: OfferedSet, offers: Offers): Omit<OfferedSet, 'uid'> {
  const { suggested_weight: _w, suggested_reps, suggested_is_pr: _p, ...rest } = set
  const waited = withOffer(held, offers).suggested_reps != null
  if ((waited && suggested_reps == null) || !sameTarget(set, held)) {
    const answered = [...(held.answered ? [held.answered] : []), ...(offers.get(held.uid) ?? [])]
      .reduce<Answered | undefined>((a, o) => {
        const { weight, reps } = !a || progressedTarget(a, o).improved ? o : a
        return { at: latest(a?.at, o.at)!, weight, reps }
      }, undefined)
    return { ...rest, ...(answered && { answered }) }
  }
  const own: Suggested = {}
  for (const key of ['suggested_weight', 'suggested_reps', 'suggested_is_pr'] as const) {
    if (held[key] != null) (own as any)[key] = held[key]
  }
  return { ...rest, ...own, ...(held.answered && { answered: held.answered }) }
}

const latest = (...moments: (string | undefined)[]) => moments.filter((at): at is string => !!at).sort().pop()

/** What a workout suggests: every set of `after`, the rule's answer (stageSuggestions) for the program
 *  read without suggestions, that has one. Also where a better one waits, whose workout may yet go. */
export function newOffers(after: ProgramDoc, held: readonly OfferedSet[], offers: Offers, now: string): Offer[] {
  const stored = new Map(held.map((s) => [s.id, s]))
  return after.days.flatMap((d) => d.exercises).flatMap((r) => r.sets).filter((s) => s.suggested_reps != null).map((s): Offer => {
    const { uid, answered } = stored.get(s.id)!
    // After what it follows, also when the clock went back.
    const last = latest(offers.get(uid)?.slice(-1)[0]?.at, answered?.at)
    return {
      set: uid,
      at: last && last >= now ? justAfter(last) : now,
      weight: s.suggested_weight ?? 0, reps: s.suggested_reps!, ...(s.suggested_is_pr && { is_pr: true }),
    }
  })
}

/** A program as if nothing had been suggested. */
export function bare(program: ProgramDoc): ProgramDoc {
  const sets = <R extends { sets: ProgramSet[] }>(row: R): R => ({
    ...row, sets: row.sets.map(({ suggested_weight: _w, suggested_reps: _r, suggested_is_pr: _p, ...set }) => set),
  })
  return { ...program, days: program.days.map((d) => ({ ...d, exercises: d.exercises.map(sets) })) }
}
