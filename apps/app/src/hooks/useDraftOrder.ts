import { useState } from 'react'

/** An order being made in a sheet: moved at once, and saved once, as the sheet closes. */
export function useDraftOrder<T extends { key: string }>(rows: T[], commit: (next: T[]) => void) {
  const [draft, setDraft] = useState<T[] | null>(null)
  const items = draft ?? rows
  return {
    items,
    move: (make: (items: T[]) => T[]) => setDraft(make(items)),
    close: () => {
      if (draft && draft.some((row, i) => row.key !== rows[i]?.key)) commit(draft)
      setDraft(null)
    },
  }
}
