import { useEffect, useState } from 'react'
import { addDays, dateToDay } from '@lyftr/shared'
import { client } from '../../lib/lyftr'

const PAGE = 400

// The day of the first workout, where that is before the account was made: history can be brought
// in from before. Null otherwise, and while it is not known.
export function useFirstDay(createdAt: string | undefined): string | null {
  const [first, setFirst] = useState<string | null>(null)
  useEffect(() => {
    if (!createdAt) return
    let live = true
    const to = addDays(dateToDay(new Date(createdAt)), -1)
    void (async () => {
      let day: string | null = null
      // Newest first, so the last row of the last page is the oldest.
      for (let offset = 0; ; offset += PAGE) {
        const rows = (await client.workoutAPI.summaries({ to, offset, limit: PAGE })) ?? []
        day = rows[rows.length - 1]?.day ?? day
        if (rows.length < PAGE) break
      }
      if (live) setFirst(day)
    })().catch(() => {})
    return () => { live = false }
  }, [createdAt])
  return first
}
