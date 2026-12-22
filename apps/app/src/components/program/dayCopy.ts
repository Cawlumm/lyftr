import { uuidV4, type EditDay, type EditRow, type Program, type ProgramDay } from '@lyftr/shared'

/** A day to add: new and empty, or what a copy of `from` will hold. */
export function newDay(at: number, rest: boolean, from?: ProgramDay | EditDay): EditDay {
  const key = uuidV4()
  const exercises: EditRow[] = (from?.exercises ?? []).map((r) => {
    const { id: _id, client_id: _client, program_day_id: _day, ...row } = r
    return {
      ...row,
      key: uuidV4(),
      sets: (r.sets ?? []).map((s) => {
        const { id: _set, suggested_reps: _reps, suggested_weight: _weight, suggested_is_pr: _pr, ...set } = s
        return { ...set, key: uuidV4() }
      }),
    }
  })
  return { key, client_id: key, order_index: at, is_rest_day: from?.is_rest_day ?? rest, name: from?.name ?? '', exercises }
}

export type OtherProgram = Pick<Program, 'id' | 'name' | 'days'>
