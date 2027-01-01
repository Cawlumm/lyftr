import { startTest, type Answer } from './start'

/** Walks a push-up test as a person answers it: the heights asked, and the step. */
function walked(first: Answer, answers: Partial<Record<number, Answer>>): [number[], number] {
  const given: Answer[] = [first]
  const asked: number[] = []
  for (;;) {
    const next = startTest('pushups', given)
    if (next.done) return [asked, (next as { step: number }).step]
    const q = next.question as { ask: 'five'; level: number }
    asked.push(q.level)
    const answer = answers[q.level]
    if (!answer) throw new Error(`no answer for height ${q.level} after ${asked.join()}`)
    given.push(answer)
  }
}

const Y = 'yes'
const N = 'no'
const S = 'no_surface'

test.each<[string, Answer, Partial<Record<number, Answer>>, number[], number]>([
  ['wall, no', 'not_yet', { 1: N }, [1], 1],
  ['not sure is the wall too', 'not_sure', { 1: N }, [1], 1],
  ['wall, then no', 'not_yet', { 1: Y, 2: N }, [1, 2], 1],
  ['up to the counter', 'not_yet', { 1: Y, 2: Y, 3: N }, [1, 2, 3], 2],
  ['up to the sofa', 'not_yet', { 1: Y, 2: Y, 3: Y, 4: N }, [1, 2, 3, 4], 3],
  ['up to the bench', 'not_yet', { 1: Y, 2: Y, 3: Y, 4: Y, 5: N }, [1, 2, 3, 4, 5], 4],
  ['the longest: six heights', 'not_yet', { 1: Y, 2: Y, 3: Y, 4: Y, 5: Y, 6: N }, [1, 2, 3, 4, 5, 6], 5],
  ['all the way', 'not_sure', { 1: Y, 2: Y, 3: Y, 4: Y, 5: Y, 6: Y }, [1, 2, 3, 4, 5, 6], 6],
  ['a few: sofa no, counter yes', 'a_few', { 3: N, 2: Y }, [3, 2], 2],
  ['a few: nothing', 'a_few', { 3: N, 2: N }, [3, 2], 1],
  ['a few: up to the floor', 'a_few', { 3: Y, 4: Y, 5: Y, 6: Y }, [3, 4, 5, 6], 6],
  ['a few: stops going up', 'a_few', { 3: Y, 4: N }, [3, 4], 3],
  ['five: floor too', 'five_or_more', { 5: Y, 6: Y }, [5, 6], 6],
  ['five: low step only', 'five_or_more', { 5: Y, 6: N }, [5, 6], 5],
  ['five: down to the bench', 'five_or_more', { 5: N, 4: Y }, [5, 4], 4],
  ['five: down to nothing, four heights', 'five_or_more', { 5: N, 4: N, 3: N, 2: N }, [5, 4, 3, 2], 1],
  ['no surface at the wall goes up', 'not_yet', { 1: S, 2: Y, 3: N }, [1, 2, 3], 2],
  ['no surface at the wall, then no', 'not_yet', { 1: S, 2: N }, [1, 2], 1],
  ['no surface at wall and counter', 'not_yet', { 1: S, 2: S, 3: N }, [1, 2, 3], 1],
  ['no surface at the sofa goes down', 'a_few', { 3: S, 2: Y, 4: N }, [3, 2, 4], 2],
  ['no surface at the low step goes down, then up past it', 'five_or_more', { 5: S, 4: Y, 6: N }, [5, 4, 6], 4],
  ['no surface at the low step, floor yes', 'five_or_more', { 5: S, 4: Y, 6: Y }, [5, 4, 6], 6],
  ['no surface anywhere below', 'five_or_more', { 5: S, 4: S, 3: S, 2: S }, [5, 4, 3, 2], 1],
  ['no surface on the way up proves nothing', 'not_yet', { 1: Y, 2: Y, 3: S, 4: S, 5: S, 6: N }, [1, 2, 3, 4, 5, 6], 2],
  ['no surface on the way down', 'five_or_more', { 5: N, 4: S, 3: Y }, [5, 4, 3], 3],
])('%s', (_, first, answers, asked, step) => {
  expect(walked(first, answers)).toEqual([asked, step])
})

test('the first answer alone never places anyone', () => {
  expect(startTest('pushups', [])).toEqual({ done: false, question: { ask: 'floor' } })
  for (const first of ['not_yet', 'a_few', 'five_or_more', 'not_sure'] as const) expect(startTest('pushups', [first]).done).toBe(false)
})

test.each(['pushups', 'pullup'] as const)('%s: from the beginning is step 1, with no test', (goal) => {
  expect(startTest(goal, ['beginning'])).toEqual({ done: true, step: 1 })
})

const pull: [Answer[], number][] = [
  [['no', 0], 1], [['no', 19], 1], [['no', 20], 2], [['no', 29], 2],
  [['no', 30, 0], 3], [['no', 45, 4], 3], [['no', 30, 5], 4], [['no', 90, 60], 4],
]

test.each(pull)('pull-up %j starts at step %i, never above 4', (answers, step) => {
  expect(startTest('pullup', answers)).toEqual({ done: true, step })
})

test('pull-up asks for a strict one first', () => {
  expect(startTest('pullup', [])).toEqual({ done: false, question: { ask: 'strict_pullup' } })
  expect(startTest('pullup', ['yes'])).toEqual({ done: true, already: true })
  expect(startTest('pullup', ['no'])).toEqual({ done: false, question: { ask: 'hang_seconds' } })
  expect(startTest('pullup', ['no', 30])).toEqual({ done: false, question: { ask: 'hold_seconds' } })
})
