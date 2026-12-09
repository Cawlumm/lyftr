import { create } from 'zustand'
import type { ImportPreview } from '@lyftr/shared'
import type { ImportFile } from '../lib/importFile'

// The file being reviewed and its preview, held in memory between Import & export and the review
// page. Not persisted: a reload loses it, and the review page then returns to Import & export.
interface ImportDraftState {
  file: ImportFile | null
  preview: ImportPreview | null
  set: (file: ImportFile, preview: ImportPreview) => void
  /** Swaps in a preview re-run for `file`. Ignored when the draft has moved on to another file (or
   *  none), so a slow answer for a file since left cannot land on the one now held. */
  setPreview: (file: ImportFile, preview: ImportPreview) => void
  /** Drops the draft and deletes the native cache copy of the file. */
  clear: () => void
}

export const useImportDraft = create<ImportDraftState>((set, get) => ({
  file: null,
  preview: null,
  set: (file, preview) => {
    const old = get().file
    if (old && old !== file) old.dispose()
    set({ file, preview })
  },
  setPreview: (file, preview) => {
    if (get().file === file) set({ preview })
  },
  clear: () => {
    get().file?.dispose()
    set({ file: null, preview: null })
  },
}))
