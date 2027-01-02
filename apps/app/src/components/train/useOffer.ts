import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { apiErrorMessage, useTranslation, type Program } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { noteSuggestions } from '../../shop/free'

/** How long "Undo" stands before the new targets are saved. */
export const OFFER_UNDO_MS = 6000

/** `lifts`: how many exercises get a new weight, which is how many suggestions are taken. `sent`: the save is out, so there is nothing left to take back. */
export interface Taken { programId: number; dayId: number; setIds: number[]; lifts: number; sent?: boolean }

// "Put on" shows the new weights at once and saves them when Undo has had its time: when the line
// closes, when the workout starts or when the page is left. The server drops a suggestion it has
// accepted, so an undo after the save could not bring the offer back.
export function useOffer(onSaved: (program: Program) => void, send?: (taken: Taken) => void) {
  const { t } = useTranslation()
  const [taken, setTaken] = useState<Taken | null>(null)
  const [error, setError] = useState('')
  const waiting = useRef<Taken | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const sender = useRef(send)
  sender.current = send
  // `flush` must stay the same function: a new one each render would run the last as a clean-up.
  const saved = useRef(onSaved)
  saved.current = onSaved

  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    waiting.current = null
  }

  const flush = useCallback(() => {
    const now = waiting.current
    if (!now) return
    clear()
    setTaken({ ...now, sent: true })
    // A page with its own order of changes sends it there.
    if (sender.current) { noteSuggestions(now.lifts); sender.current(now); setTaken(null); return }
    client.programAPI.resolveSuggestions(now.programId, { accept: now.setIds, dismiss: [] }).then(
      // Saved: the answer carries the new targets, so nothing on screen moves.
      (program) => { noteSuggestions(now.lifts); saved.current(program); setTaken(null) },
      (cause) => { setTaken(null); setError(apiErrorMessage(cause, t('train.putFailed'))) },
    )
  }, [t])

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
