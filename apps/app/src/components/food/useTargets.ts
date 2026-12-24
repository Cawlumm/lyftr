import { useOnPhone } from '../../lib/onPhone'
import { useSettingsStore } from '../../lib/lyftr'

/** The day's targets as the food pages show them. A server gives every account its own; on the phone
 *  there are none until the person types one, and 0 means none (undefined here). */
export function useTargets() {
  const onPhone = useOnPhone()
  const s = useSettingsStore((x) => x.settings)
  const shown = (n: number) => (onPhone && !n ? undefined : n)
  return {
    calories: onPhone ? shown(s.calorie_target) : s.calorie_target || 2000,
    protein_target: shown(s.protein_target),
    carb_target: shown(s.carb_target),
    fat_target: shown(s.fat_target),
  }
}
