import { useCallback, useRef, useState } from 'react'
import { apiErrorMessage, useAsyncAction, useTranslation, type UserSettingsPatch } from '@lyftr/shared'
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
  // Not useAsyncAction: nothing reads whether one of these is under way, and saying so redraws the
  // whole flow while the answer it saves is still in the air. Only the failure is state.
  const [behindFailure, setBehindFailure] = useState<{ cause: unknown } | null>(null)
  const failed = useRef(false)
  const failBehind = useCallback((failure: { cause: unknown } | null) => {
    if (!failure && !failed.current) return
    failed.current = !!failure
    setBehindFailure(failure)
  }, [])
  const latest = useRef(send)
  latest.current = send
  const runBehind = useCallback(
    async (payload: SavePayload): Promise<boolean> => {
      failBehind(null)
      try {
        await latest.current(payload)
        return true
      } catch (cause) {
        failBehind({ cause })
        return false
      }
    },
    [failBehind],
  )
  const last = useAsyncAction(send, t('onboarding.saveError'))
  const held = useRef<SavePayload>({})
  const running = useRef<Promise<unknown> | null>(null)
  const finishing = useRef(false)
  const [busy, setBusy] = useState(false)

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
        // After the save before it: what that one fails to send goes with this one, the last there is.
        await running.current
        const unsaved = held.current
        held.current = {}
        saved = await runLast({ ...answers, ...unsaved, onboarding_done: true })
        if (saved) failBehind(null)
        else held.current = { ...unsaved, ...held.current }
      } finally {
        finishing.current = false
        setBusy(false)
      }
      if (saved) flush()
      return saved
    },
    [runLast, failBehind, flush],
  )

  return {
    save,
    finish,
    /** `finish` was asked for and has not answered, waiting for an earlier save included. */
    busy,
    finishError: last.error || null,
    /** Something answered earlier is not on the account yet. */
    error: behindFailure ? apiErrorMessage(behindFailure.cause, t('onboarding.saveError')) : null,
    retry: flush,
  }
}
