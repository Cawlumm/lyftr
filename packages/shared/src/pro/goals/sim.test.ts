// A beginner over twelve weeks, printed for a person to read: SIM=1 npx jest goals/sim.

import { brief, on, Person } from './fixtures'
import type { Goal, Move } from './plans'

/** What the body gives: it grows a little with every session and tires within one. */
export function walk(goal: Goal, start: number, weeks: number, strength: number, gain: number): string[] {
  const p = new Person(goal, start)
  const out: string[] = []
  let sessions = 0
  for (let d = 0; d < weeks * 7; d++) {
    if (![0, 2, 4].includes(d % 7)) continue
    const next = p.look(on(d))
    if (next.kind !== 'session') { out.push(`day ${d}: ${next.kind}`); break }
    if (next.due !== 'due') continue
    const up = next.suggestions.find((s) => s.to)
    if (up) {
      p.move(on(d), up.to!, 8)
      out.push(`day ${d}: ${up.code} to step ${up.to}`)
    }
    const before = p.look(on(d))
    if (before.kind !== 'session') break
    const could = strength + gain * sessions
    p.train(on(d), (move: Move, asked) => {
      // Harder moves cost more of the same strength.
      const cost: Partial<Record<Move, number>> = {
        wall_pushup: 0.4, counter_pushup: 0.6, sofa_pushup: 0.75, bench_pushup: 0.9, low_step_pushup: 1.1, floor_pushup: 2,
      }
      const max = goal === 'pushups' ? Math.floor(could / cost[move]!) : move === 'hang' ? Math.floor(could * 2) : asked
      return Math.max(0, Math.min(asked, max))
    })
    sessions++
    out.push(`day ${String(d).padStart(2)} step ${before.step}: ${brief(before.blocks)}`
      + (before.suggestions.length ? `  [${before.suggestions.map((s) => s.code).join(', ')}]` : ''))
  }
  return out
}

test('a beginner over twelve weeks', () => {
  const lines = walk('pushups', 1, 12, 5, 0.6)
  if (process.env.SIM) {
    process.stdout.write(`\nPUSH-UPS, from the wall\n${lines.join('\n')}\n`)
    process.stdout.write(`\nPULL-UP, from step 1\n${walk('pullup', 1, 12, 6, 0.6).join('\n')}\n`)
  }
  expect(lines.length).toBeGreaterThan(20)
})
