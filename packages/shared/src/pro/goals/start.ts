// The start test: one question at a time, never a maximum. Answers go in, the next question or
// the first step comes out. Words are the screen's.

import type { Goal } from './plans'

export type Answer =
  /** "Start from the beginning", as the only answer: no test at all. */
  | 'beginning'
  /** Push-ups, "can you do one on the floor?", no trying. It only picks the first height to try. */
  | 'not_yet' | 'a_few' | 'five_or_more' | 'not_sure'
  /** Five clean ones with about two left? 'no_surface': nothing safe at this height to try. */
  | 'yes' | 'no' | 'no_surface'
  /** Seconds, for a hang or a hold. */
  | number

export type Question =
  | { ask: 'floor' }
  /** Push-ups: five at the height of this step (6 is the floor). */
  | { ask: 'five'; level: number }
  | { ask: 'strict_pullup' }
  | { ask: 'hang_seconds' }
  | { ask: 'hold_seconds' }

export type Start =
  | { done: false; question: Question }
  | { done: true; step: number }
  /** They have the goal already: offer the next one. */
  | { done: true; already: true }

const FLOOR = 6

/** Wall, sofa arm or low step: GUESS. */
const FIRST_HEIGHT: Partial<Record<string, number>> = { not_yet: 1, not_sure: 1, a_few: 3, five_or_more: 5 }

/** From the first height a yes goes up and a no goes down until a yes. The answer is the highest
 *  height with a yes, else step 1; a height that could not be tried proves nothing. */
function heights([first, ...tried]: readonly Answer[]): Start {
  if (first === undefined) return { done: false, question: { ask: 'floor' } }
  let level = FIRST_HEIGHT[String(first)] ?? 1
  let up = level === 1
  let proven = 0
  const seen = new Map<number, Answer>()
  const done = (): Start => ({ done: true, step: proven || 1 })
  for (let i = 0; ; i++) {
    const answer = tried[i]
    if (answer === undefined) return { done: false, question: { ask: 'five', level } }
    seen.set(level, answer)
    if (answer === 'yes') {
      proven = level
      up = true
    } else if (answer !== 'no_surface') {
      if (proven) return done()
      up = false
    }
    const by = up ? 1 : -1
    let next = level + by
    while (seen.get(next) === 'no_surface') next += by
    // Nothing above a no; and going down, the wall is not asked: either answer is step 1.
    if (next > FLOOR || seen.has(next) || (!up && next <= 1)) return done()
    level = next
  }
}

export function startTest(goal: Goal, answers: readonly Answer[]): Start {
  const ask = (question: Question): Start => ({ done: false, question })
  if (answers[0] === 'beginning') return { done: true, step: 1 }
  if (goal === 'pushups') return heights(answers)
  const [strict, hang, hold] = answers
  if (strict === undefined) return ask({ ask: 'strict_pullup' })
  if (strict === 'yes') return { done: true, already: true }
  if (hang === undefined) return ask({ ask: 'hang_seconds' })
  const hung = typeof hang === 'number' ? hang : 0
  if (hung < 20) return { done: true, step: 1 }
  if (hung < 30) return { done: true, step: 2 }
  if (hold === undefined) return ask({ ask: 'hold_seconds' })
  // Never 5 or 6 from the test.
  return { done: true, step: typeof hold === 'number' && hold >= 5 ? 4 : 3 }
}
