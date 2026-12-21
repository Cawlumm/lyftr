import type { Program } from '@lyftr/shared'
import { planFacts } from './planFacts'

const ex = (name: string) => ({ exercise: { name }, sets: [] }) as never
const day = (name: string | undefined, exercises: string[], rest = false) => ({ order_index: 0, is_rest_day: rest, name, exercises: exercises.map(ex) })
const prog = (days: unknown[]) => ({ id: 1, days }) as unknown as Program

describe('planFacts', () => {
  it('takes each workout day in order with its first exercise', () => {
    const p = prog([day('Push', ['Bench', 'Dip']), day('Pull', ['Row']), day('Legs', ['Squat']), day('Arms', ['Curl'])])
    expect(planFacts(p, 4)).toEqual([
      { day: 'Push', exercise: 'Bench' },
      { day: 'Pull', exercise: 'Row' },
      { day: 'Legs', exercise: 'Squat' },
      { day: 'Arms', exercise: 'Curl' },
    ])
  })

  it('skips rest days and unnamed days, never inventing one', () => {
    const p = prog([day('Rest', [], true), day(undefined, ['Squat']), day('Push', ['Bench'])])
    expect(planFacts(p, 2)).toEqual([
      { day: 'Push', exercise: 'Bench' },
      { day: 'Push', exercise: 'Bench' },
    ])
  })

  it('cycles the last day exercises when the plan has fewer days than facts', () => {
    const p = prog([day('Full body A', ['Squat', 'Press', 'Row'])])
    expect(planFacts(p, 4).map((f) => f.exercise)).toEqual(['Squat', 'Press', 'Row', 'Squat'])
    const q = prog([day('A', ['x']), day('B', ['Squat', 'Press'])])
    expect(planFacts(q, 4).map((f) => `${f.day}:${f.exercise}`)).toEqual(['A:x', 'B:Squat', 'B:Press', 'B:Squat'])
  })

  it('is empty when the plan has nothing to say', () => {
    expect(planFacts(null, 4)).toEqual([])
    expect(planFacts(prog([]), 4)).toEqual([])
    expect(planFacts(prog([day('Push', [])]), 4)).toEqual([])
  })
})
