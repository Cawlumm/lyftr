import { chosenTargets } from '@lyftr/shared'
import { useOnPhone } from '../../lib/onPhone'
import { useSettingsStore } from '../../lib/lyftr'

/** `chosenTargets` of the settings as they stand, wherever they are kept. */
export function useChosenTargets() {
  const onPhone = useOnPhone()
  const settings = useSettingsStore((s) => s.settings)
  // Before the phone's settings are read, and over a failed read, the figures are not known to be anybody's.
  const loaded = useSettingsStore((s) => s.loaded)
  const unread = useSettingsStore((s) => s.loadFailed)
  return onPhone && unread ? {} : chosenTargets(settings, onPhone && loaded)
}

/** The day's targets as the food pages show them: undefined where none was chosen. */
export function useTargets() {
  const chosen = useChosenTargets()
  return {
    calories: chosen.calorie_target,
    protein_target: chosen.protein_target,
    carb_target: chosen.carb_target,
    fat_target: chosen.fat_target,
  }
}
