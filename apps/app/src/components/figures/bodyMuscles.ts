import type { Exercise } from '@lyftr/shared'
import { muscleParts } from '../../utils/exerciseUtils'
import { FOCUS } from './bodyShapes'

export type Trained = Partial<Pick<Exercise, 'muscle_group' | 'secondary_muscles'>>
/** What is coloured on the body: in full orange, and lighter. */
export interface Worked {
  main: readonly string[]
  also: readonly string[]
  /** Where muscles are compared: which of the oranges in `steps` (tone.ts) a main one has. */
  step?: Readonly<Record<string, number>>
}

/** The body's own words for a muscle: the catalogue's where it has it, else the nearest part. */
export function bodyParts(muscle: string): string[] {
  const word = muscle.trim().toLowerCase().replace(/[\s_]+/g, '-')
  return word in FOCUS ? [word] : muscleParts(muscle)
}

/** Null when the main muscle is not on the body. */
export function bodyMuscles({ muscle_group, secondary_muscles }: Trained): Worked | null {
  const main = [...new Set(muscle_group ? bodyParts(muscle_group) : [])]
  if (main.length === 0) return null
  return { main, also: [...new Set((secondary_muscles ?? []).flatMap(bodyParts))].filter((m) => !main.includes(m)) }
}
