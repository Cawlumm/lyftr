import { useCallback, useRef, useState } from 'react'
import { useAsyncAction, useTranslation, type UserSettingsPatch } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import type { SavePayload } from './useOnboardingFlow'

/**
 * Saves answers behind the screens, which have already moved on. One request at a time; whatever
 * was answered meanwhile goes out together in the next. What a failed save held stays held: it goes
 * again with the next answer, with Try again, and with `finish`, which sends everything there is and
 * is the one save the flow waits for.
 */
export function useSaveOnboarding() {
  const { t } = useTranslation()
  const update = useSettingsStore((s) => s.update)
  const send = (payload: SavePayload) => update(payload as UserSettingsPatch)
  const behind = useAsyncAction(send, t('onboarding.saveError'))
  const last = useAsyncAction(send, t('onboarding.saveError'))
  const held = useRef<SavePayload>({})
  const running = useRef<Promise<unknown> | null>(null)
  const finishing = useRef(false)
  const [busy, setBusy] = useState(false)

  const { run: runBehind, reset: resetBehind } = behind
  const { run: runLast } = last

  const flush = useCallback(() => {
    if (running.current || finishing.current || Object.keys(held.current).length === 0) return
    const payload = held.current
    held.current = {}
    running.current = runBehind(payload).then((saved) => {
      running.current = null
      if (!saved) held.current = { ...payload, ...held.current }
      else if (Object.keys(held.current).length > 0) flush()
    })
  }, [runBehind])

  const save = useCallback(
    (payload: SavePayload) => {
      held.current = { ...held.current, ...payload }
      flush()
    },
    [flush],
  )

  const finish = useCallback(
    async (answers: SavePayload): Promise<boolean> => {
      if (finishing.current) return false
      finishing.current = true
      setBusy(true)
      let saved = false
      try {
        // Never beside another save. Each answer replaces the settings whole, so one that left
        // earlier and came back later would put `onboarded_at: null` back and reopen onboarding.
        await running.current
        const unsaved = held.current
        held.current = {}
        saved = await runLast({ ...answers, ...unsaved, onboarding_done: true })
        if (saved) resetBehind()
        else held.current = { ...unsaved, ...held.current }
      } finally {
        finishing.current = false
        setBusy(false)
      }
      if (saved) flush()
      return saved
    },
    [runLast, resetBehind, flush],
  )

  return {
    save,
    finish,
    /** `finish` was asked for and has not answered, waiting for an earlier save included. */
    busy,
    finishError: last.error || null,
    /** Something answered earlier is not on the account yet. */
    error: behind.error || null,
    retry: flush,
  }
}
