import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { apiErrorMessage, useTranslation, type Program } from '@lyftr/shared'
import { client } from '../../lib/lyftr'

/** How long "Undo" stands before the new targets are saved. */
export const OFFER_UNDO_MS = 6000

export interface Taken { programId: number; dayId: number; setIds: number[] }

// "Put on" shows the new weights at once and saves them when Undo has had its time: when the line
// closes, when the workout starts or when the page is left. The server drops a suggestion it has
// accepted, so an undo after the save could not bring the offer back.
export function useOffer(onSaved: (program: Program) => void) {
  const { t } = useTranslation()
  const [taken, setTaken] = useState<Taken | null>(null)
  const [error, setError] = useState('')
  const waiting = useRef<Taken | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    waiting.current = null
  }

  const flush = useCallback(() => {
    const now = waiting.current
    if (!now) return
    clear()
    client.programAPI.resolveSuggestions(now.programId, { accept: now.setIds, dismiss: [] }).then(
      // Saved: the answer carries the new targets, so nothing on screen moves.
      (program) => { onSaved(program); setTaken(null) },
      (cause) => { setTaken(null); setError(apiErrorMessage(cause, t('train.putFailed'))) },
    )
  }, [onSaved, t])

  const put = (next: Taken) => {
    flush()
    setError('')
    waiting.current = next
    setTaken(next)
    timer.current = setTimeout(flush, OFFER_UNDO_MS)
  }
  const undo = () => { clear(); setTaken(null) }

  useFocusEffect(useCallback(() => flush, [flush]))
  useEffect(() => flush, [flush])

  return { taken, error, put, undo, flush }
}
