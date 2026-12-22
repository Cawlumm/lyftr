import { useCallback, useEffect, useState } from 'react'
import { refreshServerInfo, useServerInfo, useServerStore } from './lyftr'
import { storage } from './storage'

// Whether the server takes one part of a program or a workout at a time (/info). The last answer of
// each server is kept on the phone, so a field change can wait after a start without signal.

const KEY = 'lyftr_edit_parts'
type Flag = 'program_edits' | 'workout_edits'
type Kept = Record<string, Partial<Record<Flag, boolean>>>

const read = async (): Promise<Kept> => {
  try { return JSON.parse((await storage.get(KEY)) ?? '{}') as Kept } catch { return {} }
}

/** `parts` is undefined until the server has said, now or before; `ask` asks it again. */
export function useEditParts(flag: Flag): { parts: boolean | undefined; ask: () => Promise<void> } {
  const info = useServerInfo()
  const url = useServerStore((s) => s.serverUrl)
  const [kept, setKept] = useState<Kept>({})
  const said = info ? !!info[flag] : undefined

  useEffect(() => { read().then(setKept, () => {}) }, [])
  useEffect(() => {
    if (said === undefined) return
    read().then((all) => storage.set(KEY, JSON.stringify({ ...all, [url]: { ...all[url], [flag]: said } }))).catch(() => {})
  }, [said, url, flag])

  const ask = useCallback(async () => { if (said === undefined) await refreshServerInfo() }, [said])
  return { parts: said ?? kept[url]?.[flag], ask }
}
