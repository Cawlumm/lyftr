// What programs and finished workouts share about being changed.

/** A change that cannot be made: what it is about is not there. Said, never skipped. */
export class EditError extends Error {
  constructor(public edit: 'row' | 'signal' | 'deleted') { super(edit) }
}

/** Two field changes of the same field of the same ids as one, the later value standing; else null. */
export function joinFields<F extends { t: string; patch: object }>(was: F, next: F): F | null {
  const about = (c: F) => JSON.stringify({ ...c, patch: Object.keys(c.patch).sort() })
  return about(was) === about(next) ? next : null
}
