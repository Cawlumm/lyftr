import cases from './cases/programChange.json'
import { runCases } from './cases/runner'
import { series } from './cases/series'
import { changeProgram, createProgram, type ChangeContext, type ProgramEdit } from './programChange'
import type { ProgramDoc } from './programDoc'

runCases(cases, series('programChange'))

// The exact ends of Undo, which the cases cannot hold: the server reads its own clock.
describe('undo', () => {
  let ids = 0
  const at = (now: string): ChangeContext => ({ now, nextId: () => ++ids, trackingType: () => 'weight_reps' })
  const change = (program: ProgramDoc, now: string, edit: ProgramEdit) => changeProgram(program, [], edit, at(now)).program
  const threeDays = () => {
    ids = 0
    return createProgram(1, { name: 'P', days: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] }, at('2026-01-01T00:00:00.000Z'))
  }
  const names = (program: ProgramDoc) => program.days.map((d) => d.name).join('')

  it.each([
    ['exactly thirty days later', '2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z', true],
    ['within that second', '2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.999Z', true],
    ['a second past thirty days', '2026-01-01T00:00:00.000Z', '2026-01-31T00:00:01.000Z', false],
    // The server compares to the whole second.
    ['removed within a second, to its end', '2026-01-01T00:00:00.500Z', '2026-01-31T00:00:00.999Z', true],
    ['removed within a second, the next one', '2026-01-01T00:00:00.500Z', '2026-01-31T00:00:01.000Z', false],
  ])('%s', (_, removed, restored, kept) => {
    const without = change(threeDays(), removed, { type: 'removeDay', dayId: 2 })
    const restore = () => change(without, restored, { type: 'restoreDay', dayId: 2 })
    if (kept) expect(names(restore())).toBe('ABC')
    else expect(restore).toThrow('ENTRY_NOT_FOUND')
  })

  // ORDER BY removed_at DESC, id DESC (program_removed.go).
  it('takes two removals of one instant in the order of their numbers', () => {
    const now = '2026-01-01T00:00:00.000Z'
    let program = change(threeDays(), now, { type: 'removeDay', dayId: 2 })
    program = change(program, now, { type: 'removeDay', dayId: 1 })
    program = change(program, now, { type: 'restoreDay', dayId: 1 })
    expect(names(change(program, now, { type: 'restoreDay', dayId: 2 }))).toBe('ACB')
  })
})
