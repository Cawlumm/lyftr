import type { ProgramDay } from '@lyftr/shared'
import type { ChangedDay } from '@lyftr/shared/src/pro/types'
import { linesOf } from './words'

const plan = [{ exercises: [{ id: 4, exercise_id: 1, exercise: { id: 1, name: 'Triceps Pushdown' }, sets: [] }] }] as unknown as ProgramDay[]
const t = ((key: string, values?: { names?: string }) => `${key} ${values?.names ?? ''}`) as never

// Another place put a stand-in in the row, fewer days then left that out.
it('names a stand-in that was left out after the lift it stood for', () => {
  const day = { exercises: [], why: [{ code: 'waits', lift: '4:9', exercise_id: 9 }] } as unknown as ChangedDay
  expect(linesOf(day, plan, 'lb' as never, t)[0].why).toEqual(['fit.why.waits Triceps Pushdown'])
})
