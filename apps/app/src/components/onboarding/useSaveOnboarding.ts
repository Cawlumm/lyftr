import { useCallback, useRef, useState } from 'react'
import { apiErrorMessage, useTranslation, type UserSettingsPatch } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import type { SavePayload } from './useOnboardingFlow'

/**
 * Saves answers behind the screens, which have already moved on. One request at a time; whatever
 * was answered meanwhile goes out together in the next. What a failed save held stays held: it goes
 * again with the next answer and with Try again. Nothing waits for these: finishing keeps every
 * answer on the phone and the settings store sends them (finishOnboarding).
 */
export function useSaveOnboarding() {
  const { t } = useTranslation()
  const update = useSettingsStore((s) => s.update)
  // Not useAsyncAction: nothing reads whether one of these is under way, and saying so redraws the
  // whole flow while the answer it saves is still in the air. Only the failure is state.
  const [behindFailure, setBehindFailure] = useState<{ cause: unknown } | null>(null)
  const failed = useRef(false)
  const failBehind = useCallback((failure: { cause: unknown } | null) => {
    if (!failure && !failed.current) return
    failed.current = !!failure
    setBehindFailure(failure)
  }, [])
  const latest = useRef(update)
  latest.current = update
  const runBehind = useCallback(
    async (payload: SavePayload): Promise<boolean> => {
      failBehind(null)
      try {
        await latest.current(payload as UserSettingsPatch)
        return true
      } catch (cause) {
        failBehind({ cause })
        return false
      }
    },
    [failBehind],
  )
  const held = useRef<SavePayload>({})
  const running = useRef<Promise<unknown> | null>(null)
  const stopped = useRef(false)

  const flush = useCallback(() => {
    if (running.current || stopped.current || Object.keys(held.current).length === 0) return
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

  /** Onboarding is finishing: what is held here goes with the rest, so nothing more is sent. */
  const stop = useCallback(() => {
    stopped.current = true
    held.current = {}
  }, [])

  return {
    save,
    stop,
    /** Something answered earlier is not on the account yet. */
    error: behindFailure ? apiErrorMessage(behindFailure.cause, t('onboarding.saveError')) : null,
    retry: flush,
  }
}
