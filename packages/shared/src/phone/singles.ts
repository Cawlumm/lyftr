import './marker'
import type { Kind } from './store'

/** What may exist once: the second of a pair is the first under another uid. */
export function only(kind: Kind, day: string | null, body: any): string | null {
  if (kind === 'weight' || kind === 'week_number') return day && `${kind} ${day}`
  if (kind === 'tracking') return `tracking ${body.exercise}`
  if (kind === 'settings') return 'settings'
  // As the food rules tell them apart: the name and brand as written.
  if (kind === 'favourite' || kind === 'own_food') return `${kind} ${JSON.stringify([body.name, body.brand ?? ''])}`
  if (kind === 'exercise') return body.archived ? null : `exercise ${String(body.name).toLowerCase()}`
  return null
}
