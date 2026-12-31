import type { ImportPreview, ImportPreviewExercise } from '@lyftr/shared'

export const exercise = (over: Partial<ImportPreviewExercise> & { source_name: string }): ImportPreviewExercise => ({
  count: 6, workouts: 2, match: null, suggestions: [], new_guess: null, ...over,
})

export const matchedExercise = (name: string, id = 1) => exercise({ source_name: name, match: { id, name, how: 'exact' } })

export const makePreview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  format: 'set_rows', unit: 'kg', needs_unit: false, needs_distance_unit: false, needs_date_order: false,
  workouts: 3, sets: 20, first_date: '2026-03-01', last_date: '2026-03-20', already_imported: 0,
  exercises: [matchedExercise('Bench Press')], warnings: [], ...over,
})
