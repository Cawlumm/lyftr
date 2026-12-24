// What programs and finished workouts share about being changed.

/** A change that cannot be made: what it is about is not there. Said, never skipped. */
export class EditError extends Error {
  /** `partly`: the rest of what went out with it was saved, as this document, and only `lost` was not. */
  constructor(public edit: 'row' | 'signal' | 'deleted', public partly?: { doc: unknown; lost: unknown }) { super(edit) }
}

/** Two field changes of the same field of the same ids as one, the later value standing; else null. */
export function joinFields<F extends { t: string; patch: object }>(was: F, next: F): F | null {
  const about = (c: F) => JSON.stringify({ ...c, patch: Object.keys(c.patch).sort() })
  return about(was) === about(next) ? next : null
}

// The name the page knows a row by: the one the copy held has for its id, else the client_id it was
// added with, else its id. Held names matter after a save of a whole document gave rows new ids
// (`byPlace` in the answer to it). `held` pairs each row with its kind, ids being each table's own.
export function rowNames(held: Iterable<readonly [string, { id?: number; key: string }]>) {
  const byId = new Map<string, string>()
  for (const [kind, row] of held) if (row.id != null) byId.set(`${kind}${row.id}`, row.key)
  const used = new Set<string>()
  return (kind: string, row: { id?: number; client_id?: string }): string => {
    let key = byId.get(`${kind}${row.id}`) ?? (row.client_id || `${kind}${row.id}`)
    // Never two rows by one name.
    while (used.has(key)) key = `${key}~`
    used.add(key)
    return key
  }
}
