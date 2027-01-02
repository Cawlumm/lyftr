import type { Exercise } from '@lyftr/shared'
import { BY_UID, FIGURES } from './figures.generated'

export type FigureName = keyof typeof FIGURES
export type Picture = number | { uri: string }
export interface Pictures { row: Picture; still: Picture; moving?: Picture }

/** The drawn figure of a catalogue exercise, by its lasting id. A person's own exercise has none,
 *  whatever it is called; nor has a row from a server too old to send the id. */
export const figureFor = (exercise: Pick<Exercise, 'uid' | 'is_custom'> | null | undefined): FigureName | undefined =>
  exercise?.uid && !exercise.is_custom ? BY_UID[exercise.uid] : undefined

export const picturesOf = (name: FigureName): Pictures => FIGURES[name]
