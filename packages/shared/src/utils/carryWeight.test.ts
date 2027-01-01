import { blankSessionSet, createWorkoutSession } from '../stores/workoutSession'
import { createMemoryStorage } from '../testing/memoryStorage'

// Every way to get to the same numbers. A step is [set, 'w' or 'r', the values typed one after another],
// or 'log', 'undo', 'add', ['remove', set].
type Step = readonly [number, 'w' | 'r', ...number[]] | 'log' | 'undo' | 'add' | readonly ['remove', number]

function run(sets: readonly (readonly [reps: number, weight: number, warmup?: boolean])[], steps: readonly Step[]) {
  const use = createWorkoutSession(createMemoryStorage())
  const store = () => use.getState()
  store().startSession('A', [{
    exercise_id: 1, exercise: { id: 1, name: 'Squat' } as never, notes: '',
    sets: sets.map(([reps, weight, warm], i) => ({ ...blankSessionSet(i + 1), target_reps: reps, actual_reps: reps, target_weight: weight, actual_weight: weight, is_warmup: !!warm })),
  }])
  for (const s of steps) {
    if (s === 'log') store().completeSet(0, store().session!.exercises[0].sets.findIndex((x) => !x.completed && !x.is_warmup))
    else if (s === 'undo') store().undoLast()
    else if (s === 'add') store().addSet(0)
    else if (s[0] === 'remove') store().removeSet(0, s[1])
    else {
      // A tap on the number, as the pad says it.
      store().settleWeight()
      for (const v of s.slice(2) as number[]) store().updateSet(0, s[0] as number, s[1] === 'w' ? 'actual_weight' : 'actual_reps', v)
    }
  }
  return store().session!.exercises[0].sets.map((s) => `${s.actual_reps}x${s.actual_weight}`).join(' ')
}
const empty = [[10, 0], [10, 0], [10, 0]] as const
const at100 = [[10, 100], [10, 100], [10, 100]] as const
const mixed = [[5, 0], [10, 0], [15, 0], [5, 0]] as const

it.each<[string, readonly (readonly [number, number, boolean?])[], Step[], string]>([
  ['weight, the reps as planned', empty, [[0, 'w', 1, 13, 130]], '10x130 10x130 10x130'],
  ['weight then reps', empty, [[0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 10x0 10x0'],
  ['reps then weight', empty, [[0, 'r', 3], [0, 'w', 1, 13, 130]], '3x130 10x0 10x0'],
  ['weight, logged, then reps', empty, [[0, 'w', 130], 'log', [0, 'r', 3]], '3x130 10x0 10x0'],
  ['weight, reps, then the weight again', empty, [[0, 'w', 130], [0, 'r', 3], [0, 'w', 1, 14, 140]], '3x140 10x0 10x0'],
  ['weight put right twice, then reps', empty, [[0, 'w', 200], [0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 10x0 10x0'],
  ['the reps typed digit by digit', empty, [[0, 'w', 60], [0, 'r', 1, 12]], '12x60 10x60 10x60'],
  ['back to ten reps', empty, [[0, 'w', 130], [0, 'r', 3], [0, 'r', 1, 10]], '10x130 10x130 10x130'],
  ['over a planned weight: weight then reps', at100, [[0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 10x100 10x100'],
  ['over a planned weight: reps then weight', at100, [[0, 'r', 3], [0, 'w', 1, 13, 130]], '3x130 10x100 10x100'],
  ['corrected down, then a heavy triple', at100, ['log', [0, 'w', 6, 60], [0, 'r', 3], [0, 'w', 1, 13, 130]], '3x130 10x60 10x60'],
  ['the same, the reps last', at100, ['log', [0, 'w', 6, 60], 'undo', 'log', [0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 10x60 10x60'],
  ['corrected down, then weight and reps in the pad\'s order', at100, ['log', [0, 'w', 6, 60], [0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 10x60 10x60'],
  ['corrected down before it is logged, then a heavy triple', at100, [[0, 'w', 6, 60], 'log', [0, 'r', 3], [0, 'w', 1, 13, 130]], '3x130 10x60 10x60'],
  ['corrected up and down', at100, ['log', [0, 'w', 7, 70], [0, 'w', 1, 12, 120], [0, 'w', 5, 50]], '10x50 10x50 10x50'],
  ['down after the triple reaches all', at100, [[0, 'r', 3], [0, 'w', 1, 13, 130], [0, 'w', 4, 40]], '3x40 10x40 10x40'],
  ['5, 10, 15, 5', mixed, [[0, 'w', 1, 10, 100]], '5x100 10x0 15x0 5x100'],
  ['5, 10, 15, 5, then eight reps', mixed, [[0, 'w', 100], [0, 'r', 8]], '8x100 10x100 15x0 5x100'],
  ['5, 10, 15, 5, then two', mixed, [[0, 'w', 100], [0, 'r', 2]], '2x100 10x0 15x0 5x0'],
  ['a weight changed by hand stays', empty, [[0, 'w', 60], [1, 'w', 5, 50], [0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 10x50 10x50'],
  ['reps changed by hand: the set is left alone', empty, [[0, 'w', 60], [1, 'r', 8], [0, 'w', 1, 13, 130], [0, 'r', 3]], '3x130 8x60 10x0'],
  ['logged and undone in between', empty, [[0, 'w', 130], 'log', 'undo', [0, 'r', 3]], '3x130 10x0 10x0'],
  ['a later set is logged: the ones after follow that one', empty, [[0, 'w', 60], 'log', 'log', [0, 'r', 3]], '3x60 10x60 10x60'],
  ['a set added in between', empty, [[0, 'w', 130], 'add', [0, 'r', 3]], '3x130 10x0 10x0 10x0'],
  ['a set added, then the weight again', empty, [[0, 'w', 60], 'add', [0, 'w', 7, 70]], '10x70 10x70 10x70 10x70'],
  ['a set added to a single one', [[10, 0]], [[0, 'w', 130], 'add', [0, 'r', 3]], '3x130 10x0'],
  ['a set removed in between', empty, [[0, 'w', 130], ['remove', 1], [0, 'r', 3]], '3x130 10x0'],
  ['removed and brought back', empty, [[0, 'w', 130], ['remove', 1], 'undo', [0, 'r', 3]], '3x130 10x0 10x0'],
  ['a warm-up neither gives nor takes', [[10, 0, true], [10, 0], [10, 0, true], [10, 0]], [[0, 'w', 20], [1, 'w', 130], [1, 'r', 3]], '10x20 3x130 10x0 10x0'],
  ['cleared, then reps', at100, [[0, 'w', 0], [0, 'r', 3]], '3x0 10x0 10x0'],
])('%s', (_name, sets, steps, expected) => { expect(run(sets, steps)).toBe(expected) })

it('no order of typing leaves a set of ten with more than it had once the triple stands', () => {
  const weights: Step[] = [[0, 'w', 1, 13, 130], [0, 'w', 6, 60], [0, 'w', 2, 20, 200]]
  const moves: Step[] = [...weights, [0, 'r', 3], [0, 'r', 1, 10], 'log', 'undo']
  for (const start of [empty, at100]) {
    for (const a of moves) for (const b of moves) for (const c of moves) for (const d of moves) {
      const out = run(start, [a, b, c, d, [0, 'w', 1, 13, 130], [0, 'r', 3]])
      const steps = JSON.stringify([start[0], a, b, c, d])
      // Logging a second set makes that one lead; those lists are not about this.
      if ([a, b, c, d].filter((m) => m === 'log').length > 1) continue
      for (const s of out.split(' ').slice(1)) expect([steps, Number(s.split('x')[1]) <= start[0][1]]).toEqual([steps, true])
    }
  }
})
