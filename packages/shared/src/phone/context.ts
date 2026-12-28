import './marker'
import type { PhoneWorkout, WorkoutDoc } from './documents'
import type { Doc, Reader, Writer } from './store'

/** An entry of the list the app carries (apps/app/assets/exercises.json). */
export interface CatalogExercise {
  n: number
  /** The catalogue's lasting id: what a document names it by. */
  id: string
  slug: string
  name: string
  name_es: string
  muscle_group: string
  secondary_muscles: string[]
  equipment: string
  category: string
  tracking_type: string
  /** No longer listed by the catalogue: not offered, still readable. */
  hidden?: boolean
}

/** What every area of the phone's backend is given. */
export interface PhoneContext {
  /** As Store.read and Store.write, refused (ACCOUNT_NOT_FOUND) when there is no person here: a call
   *  that lands after "delete everything" must not begin a new database. */
  read<T>(task: (tx: Reader) => Promise<T>): Promise<T>
  write<T>(task: (tx: Writer) => Promise<T>): Promise<T>
  catalogue: readonly CatalogExercise[]
  now(): Date
  /** The reader's language, as a tag. */
  locale(): string
  /** Every workout, read once and kept until one is written. Never change what it hands out. */
  workouts(tx: Reader): Promise<readonly Doc<WorkoutDoc>[]>
  /** What `make` builds out of the workouts, kept while they, the exercises and the language stay. */
  kept(docs: readonly Doc<WorkoutDoc>[], make: () => PhoneWorkout[]): PhoneWorkout[]
  /** The exercises in the logged workouts, by lasting id, with the latest start. */
  logged(tx: Reader): Promise<Map<string, string>>
  onHistoryChanged(workoutId?: number): void
}
