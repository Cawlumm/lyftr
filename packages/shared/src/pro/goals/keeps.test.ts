// Everybody here does exactly what is asked. A gap of 10 to 20 days must never cost them a pass,
// except at the pull-up's lowerings (step 4), which start again after ten days.

import { random } from '../try/history'
import { on, Person } from './fixtures'
import { PLANS, type Goal } from './plans'

test.each(['pushups', 'pullup'] as Goal[])('%s: no pass is lost to a gap of 10 to 20 days', (goal) => {
  const lost: string[] = []
  let checked = 0
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed)
    const int = (n: number) => Math.floor(r() * n)
    const p = new Person(goal, 1 + int(PLANS[goal].length))
    p.state.row = r() < 0.8
    let day = 0
    for (let i = 0; i < 40; i++) {
      const gap = r() < 0.3 ? 10 + int(11) : 2 + int(5)
      let next = p.look(on(day))
      if (next.kind !== 'session') break
      const up = next.suggestions.find((s) => s.code === 'move_up')
      if (up && r() < 0.3) {
        p.move(on(day), up.to!, 8)
        next = p.look(on(day))
        if (next.kind !== 'session') break
      }
      const { step, passes, why } = next
      p.train(on(day))
      day += gap
      const after = p.look(on(day))
      // Only the light session itself is judged: the one that came after such a gap.
      if (after.kind !== 'session' || after.step !== step || !why.includes('break') || (goal === 'pullup' && step === 4)) continue
      if (passes) checked++
      // The gap now ahead may itself clear them, from three weeks on.
      if (gap <= 20 && after.passes < passes) lost.push(`seed ${seed} session ${i} step ${step}: ${passes} to ${after.passes}`)
    }
  }
  expect(lost.slice(0, 5)).toEqual([])
  expect(checked).toBeGreaterThan(50)
})
