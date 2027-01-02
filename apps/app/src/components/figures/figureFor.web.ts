import type { Exercise } from '@lyftr/shared'
import type * as Phone from './figures.generated'
import { BY_NAME, BY_UID } from './webFigures.generated'

// The browser's twin of figureFor.ts: the export holds the pictures as plain files, named in a short list
// (scripts/web-figures.mjs). The dev server has no such files and takes the phone's table; Metro drops that
// branch from the export, and the table with it.
const phone: typeof Phone | null = __DEV__ ? require('./figures.generated') : null

export type FigureName = keyof typeof Phone.FIGURES
export type Picture = number | { uri: string }
export interface Pictures { row: Picture; still: Picture; moving?: Picture }

const files = new Map([...BY_UID.matchAll(/(.{8})(.{9})/g)].map(([, id, file]) => [id, file]))

/** Its name, which here may be the start of the exercise's id: only picturesOf reads it. */
export const figureFor = (exercise: Pick<Exercise, 'uid' | 'is_custom'> | null | undefined): FigureName | undefined => {
  if (!exercise?.uid || exercise.is_custom) return undefined
  if (phone) return phone.BY_UID[exercise.uid]
  const id = exercise.uid.slice(0, 8)
  return files.has(id) ? (id as FigureName) : undefined
}

export function picturesOf(name: FigureName): Pictures {
  if (phone) return phone.FIGURES[name]
  const file = files.get(name) ?? BY_NAME[name] ?? ''
  const at = (end: string) => ({ uri: `/assets/figures/${file.slice(0, 8)}${end}` })
  const ext = { a: '.avif', w: '.webp' }[file[8]]
  return { row: at('-row.webp'), still: at('-still.webp'), moving: ext ? at(ext) : undefined }
}
