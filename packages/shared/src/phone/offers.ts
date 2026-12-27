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

type Target = Pick<ProgramSet, 'target_reps' | 'target_weight' | 'target_duration' | 'target_distance'>
type Suggested = Pick<ProgramSet, 'suggested_weight' | 'suggested_reps' | 'suggested_is_pr'>

export interface Offer {
  /** The uid of the program's set. */
  set: string
  /** The target that was beaten. With another target the offer says nothing. */
  beat: Target
  at: string
  weight: number
  reps: number
  is_pr?: true
}

/** By the uid of the set, oldest first. */
export type Offers = ReadonlyMap<string, Offer[]>

/** A set as a program document holds it. */
export type OfferedSet = ProgramSet & { uid: string; answered_at?: string }

export function offersOf(workouts: readonly Doc<WorkoutDoc>[]): Offers {
  const out = new Map<string, Offer[]>()
  for (const { body } of workouts) {
    for (const offer of body.offers ?? []) out.set(offer.set, [...(out.get(offer.set) ?? []), offer])
  }
  for (const list of out.values()) list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.weight - b.weight || a.reps - b.reps))
  return out
}

const near = (a = 0, b = 0) => Math.abs(a - b) < 0.01
const sameTarget = (a: Target, b: Target) => a.target_reps === b.target_reps && near(a.target_weight, b.target_weight)
  && near(a.target_duration, b.target_duration) && near(a.target_distance, b.target_distance)

/** A set with what waits for an answer, and without what only a document holds. */
export function withOffer({ uid, answered_at, ...set }: OfferedSet, offers: Offers): ProgramSet {
  let out: ProgramSet = set
  for (const offer of offers.get(uid) ?? []) {
    if ((answered_at && offer.at <= answered_at) || !sameTarget(offer.beat, set)) continue
    // Two phones may each have beaten the target without knowing of the other.
    const better = out.suggested_reps == null || progressedTarget({ weight: out.suggested_weight ?? 0, reps: out.suggested_reps }, offer).improved
    if (!better) continue
    out = { ...set, suggested_weight: offer.weight, suggested_reps: offer.reps, ...(offer.is_pr && { suggested_is_pr: true }) }
    if (!offer.is_pr) delete out.suggested_is_pr
  }
  return out
}

/** A set to store: a suggestion stays where it lies, and one the change took away is answered, as are
 *  those for another target. Answered up to the last one this phone knows of, never up to its clock:
 *  another phone may have earned a better one meanwhile. */
export function withoutOffer(set: ProgramSet, held: OfferedSet, offers: Offers): Omit<OfferedSet, 'uid'> {
  const { suggested_weight: _w, suggested_reps, suggested_is_pr: _p, ...rest } = set
  const waited = withOffer(held, offers).suggested_reps != null
  const answered = (waited && suggested_reps == null) || !sameTarget(set, held)
  const answered_at = latest(held.answered_at, answered ? offers.get(held.uid)?.slice(-1)[0]?.at : undefined)
  const own: Suggested = {}
  if (!answered) {
    for (const key of ['suggested_weight', 'suggested_reps', 'suggested_is_pr'] as const) {
      if (held[key] != null) (own as any)[key] = held[key]
    }
  }
  return { ...rest, ...own, ...(answered_at && { answered_at }) }
}

const latest = (...moments: (string | undefined)[]) => moments.filter((at): at is string => !!at).sort().pop()

/** What a workout suggests: every set of `after`, the rule's answer (stageSuggestions) for the program
 *  read without suggestions, that has one. Also where a better one waits, whose workout may yet go. */
export function newOffers(after: ProgramDoc, held: readonly OfferedSet[], offers: Offers, now: string): Offer[] {
  const stored = new Map(held.map((s) => [s.id, s]))
  return after.days.flatMap((d) => d.exercises).flatMap((r) => r.sets).filter((s) => s.suggested_reps != null).map((s): Offer => {
    const { uid, answered_at } = stored.get(s.id)!
    // After what it follows, also when the clock went back.
    const last = latest(offers.get(uid)?.slice(-1)[0]?.at, answered_at)
    return {
      set: uid,
      beat: { target_reps: s.target_reps, target_weight: s.target_weight, target_duration: s.target_duration ?? 0, target_distance: s.target_distance ?? 0 },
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
