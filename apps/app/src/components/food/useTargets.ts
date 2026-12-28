import { useOnPhone } from '../../lib/onPhone'
import { useSettingsStore } from '../../lib/lyftr'

/** The day's targets as the food pages show them. A server gives every account its own; on the phone
 *  there are none until the person types one, and 0 means none (undefined here). */
export function useTargets() {
  const onPhone = useOnPhone()
  const s = useSettingsStore((x) => x.settings)
  // Over a failed read the figures are defaults, which on the phone nobody chose.
  const unread = useSettingsStore((x) => x.loadFailed)
  const shown = (n: number) => (onPhone && (unread || !n) ? undefined : n)
  return {
    calories: shown(onPhone ? s.calorie_target : s.calorie_target || 2000),
    protein_target: shown(s.protein_target),
    carb_target: shown(s.carb_target),
    fat_target: shown(s.fat_target),
  }
}
