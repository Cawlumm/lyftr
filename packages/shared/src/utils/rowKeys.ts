// The name a change knows a row by. It follows the row's own identity, never its place: the name it
// already has in the copy held (by server id, else by the client_id it was made with), else that
// client_id, else its id. So a row deleted elsewhere takes its name with it.

export interface Named { id?: number; client_id?: string; key: string }

// `held` pairs each row with its kind ('d' day, 'r' or 'e' exercise, 's' set): ids are each
// table's own, so a day and a set may share one.
export function rowKeys(held: Iterable<readonly [string, Named]>) {
  const byId = new Map<string, string>()
  const byClient = new Map<string, string>()
  for (const [kind, row] of held) {
    if (row.id != null) byId.set(`${kind}${row.id}`, row.key)
    byClient.set(`${kind}${row.client_id ?? row.key}`, row.key)
  }
  const used = new Set<string>()
  return (prefix: string, row: { id?: number; client_id?: string }): string => {
    let key = (row.id != null ? byId.get(`${prefix}${row.id}`) : undefined)
      ?? (row.client_id ? byClient.get(`${prefix}${row.client_id}`) ?? row.client_id : `${prefix}${row.id}`)
    // Never two rows by one name.
    while (used.has(key)) key = `${key}~${row.id}`
    used.add(key)
    return key
  }
}

/** A change that cannot be made any more, or could not be made without signal. Said, never skipped. */
export class EditError extends Error {
  constructor(public edit: 'row' | 'signal' | 'deleted') { super(edit) }
}

/** Marks what goes wrong while a save is out: it may have been made. */
export const whileSaving = <T>(save: Promise<T>): Promise<T> => save.catch((err) => {
  if (err && typeof err === 'object') (err as { saving?: boolean }).saving = true
  throw err
})
