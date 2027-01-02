// How a person's own workouts compare with the shared minutes model (`utils/planMinutes.ts`): "less
// time" (plan section 3.4) is bent towards what their last workouts of that day really took.

import { planSeconds } from '../utils/planMinutes'
import type { Trained } from './types'

/** How this person's last three workouts of a day compare with the model; null without any. Held between
 *  half and double, for a workout left open or ticked off afterwards. */
export function ownPace(history: readonly Trained[], dayId: number | undefined, today: string, dayOf: (w: Trained) => string): number | null {
  const ratios = history
    .filter((w) => dayId != null && w.program_day_id === dayId && (w.duration ?? 0) > 0 && dayOf(w) <= today)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, 3)
    .flatMap((w) => {
      // A workout saves 0 where the plan said nothing about rest.
      const model = planSeconds((w.exercises ?? []).map((e) => ({ ...e, rest_seconds: e.rest_seconds || undefined })))
      return model > 0 ? [w.duration! / model] : []
    })
    .sort((a, b) => a - b)
  if (!ratios.length) return null
  const mid = ratios.length >> 1
  const median = ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2
  return Math.min(2, Math.max(0.5, median))
}
