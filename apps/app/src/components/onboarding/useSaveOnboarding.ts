import { useCallback, useRef } from 'react'
import { useAsyncAction, useTranslation, type UserSettingsPatch } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import type { SavePayload } from './useOnboardingFlow'

// Saves a step through the settings store. A failure keeps the step (the caller moves on only
// from `then`), says why in `error`, and `retry` runs the same save again. The
// busy flag is what disables a second tap while one is in flight.
export function useSaveOnboarding() {
  const { t } = useTranslation()
  const update = useSettingsStore((s) => s.update)
  const action = useAsyncAction(async (payload: SavePayload) => {
    if (Object.keys(payload).length > 0) await update(payload as UserSettingsPatch)
  }, t('onboarding.saveError'))
  const inFlight = useRef(false)
  const pending = useRef<{ payload: SavePayload; then: () => void } | null>(null)

  const { run } = action
  const save = useCallback(
    async (payload: SavePayload, then: () => void): Promise<boolean> => {
      if (inFlight.current) return false
      inFlight.current = true
      pending.current = { payload, then }
      try {
        if (!(await run(payload))) return false
        pending.current = null
        then()
        return true
      } finally {
        inFlight.current = false
      }
    },
    [run],
  )
  const retry = useCallback(() => {
    const p = pending.current
    if (p) void save(p.payload, p.then)
  }, [save])

  return { save, retry, busy: action.busy, error: action.error || null, reset: action.reset }
}
