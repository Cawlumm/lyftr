import { create } from 'zustand'
import { distanceUnitFromSettings, unitKnown } from '@lyftr/shared'
import { useSettingsStore } from './lyftr'

// Whether the unit on screen is the account's own. While it is not, nothing takes a weight or a
// distance (SetFields, the weigh-in fields) and the question is asked (UnitQuestion).
export const useUnitKnown = (): boolean => useSettingsStore(unitKnown)

// The unit to show figures and labels in: '' while it is unknown, which the formatting in
// @lyftr/shared reads as a dash and no unit. For what is shown, never for what is saved.
export const useDisplayUnit = (): 'lbs' | 'kg' | '' => {
  const known = useUnitKnown()
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  return known ? unit : ''
}

// The distance unit to show and type in: '' while the account's units are not known.
export const useDistanceUnit = (): 'km' | 'mi' | '' => {
  const known = useUnitKnown()
  const settings = useSettingsStore((s) => s.settings)
  return known ? distanceUnitFromSettings(settings) : ''
}

// Whether the question is up. One flag, so any locked field can raise the screen's one sheet.
export const useUnitAsk = create<{ asking: boolean; ask: (on: boolean) => void }>((set) => ({
  asking: false,
  ask: (asking) => set({ asking }),
}))
