import { useCallback, useRef } from 'react'
import { useAsyncAction, useTranslation, type UserSettingsPatch } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import type { WeightUnit } from './options'
import type { SavePayload, StepKey } from './useOnboardingFlow'

const FIELDS: Record<StepKey, readonly (keyof SavePayload)[]> = {
  goal: ['goal'],
  training: ['days_per_week', 'experience'],
  equipment: ['equipment'],
  units: ['weight_unit'],
  building: [],
  plan: [],
}

// What one step saves: its own answered fields and nothing else, so a step never rewrites what
// an earlier one (or the account) already holds. Nothing answered, nothing to send.
export function stepPayload(step: StepKey, all: SavePayload): SavePayload {
  const out: Record<string, unknown> = {}
  for (const f of FIELDS[step]) if (all[f] !== undefined) out[f] = all[f]
  return out as SavePayload
}

// The units step saves what its rows show, the device default included, so it is built from the unit and not from the answers.
export const unitPayload = (unit: WeightUnit): SavePayload => ({ weight_unit: unit })

// Saves a step through the settings store. A failure keeps the step (the caller moves on only
// when `save` resolves true), says why in `error`, and `retry` runs the same save again. The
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
    async (payload: SavePayload, then: () => void) => {
      if (inFlight.current) return
      inFlight.current = true
      pending.current = { payload, then }
      try {
        if (await run(payload)) {
          pending.current = null
          then()
        }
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
