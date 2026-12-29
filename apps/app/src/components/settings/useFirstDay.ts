import { useEffect, useState } from 'react'
import { addDays, dateToDay } from '@lyftr/shared'
import { client, useAuthStore, useServerStore } from '../../lib/lyftr'

const PAGE = 400

// The API lists newest first only, so the oldest takes every page: asked for once a session.
const asked = new Map<string, Promise<string | null>>()

async function oldestBefore(to: string): Promise<string | null> {
  let day: string | null = null
  // Newest first, so the last row of the last page is the oldest.
  for (let offset = 0; ; offset += PAGE) {
    const rows = (await client.workoutAPI.summaries({ to, offset, limit: PAGE })) ?? []
    day = rows[rows.length - 1]?.day ?? day
    if (rows.length < PAGE) return day
  }
}

// The day of the first workout, where that is before the account was made: history can be brought
// in from before. Null otherwise, and while it is not known.
export function useFirstDay(createdAt: string | undefined): string | null {
  const [first, setFirst] = useState<string | null>(null)
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  useEffect(() => {
    if (!createdAt) return
    let live = true
    const key = `${serverUrl}|${userId}|${createdAt}`
    let answer = asked.get(key)
    if (!answer) {
      answer = oldestBefore(addDays(dateToDay(new Date(createdAt)), -1))
      asked.set(key, answer)
      // A failed read is asked again next time.
      answer.catch(() => asked.delete(key))
    }
    answer.then((day) => { if (live) setFirst(day) }, () => {})
    return () => { live = false }
  }, [createdAt, userId, serverUrl])
  return first
}
