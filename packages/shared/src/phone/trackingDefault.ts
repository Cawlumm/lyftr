import './marker'
import type { TrackingType } from '../utils/trackingType'

/** What a set of an exercise asks for when nobody chose (stores.DefaultTrackingType). The answers
 *  both must give are in cases/defaultTrackingType.json. An own exercise has no slug. */
export const defaultTrackingType = (category: string, slug = ''): TrackingType => {
  if (category === 'cardio') return 'distance_time'
  return category === 'stretching' || slug === 'plank' ? 'time' : 'weight_reps'
}
