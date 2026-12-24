// Saving, loading and deleting the phone's own data. Null until the backup slice gives it: every row
// that would offer one of these is absent meanwhile (Welcome back, Settings).
export interface BackupFiles {
  save: () => void
  load: () => void
  /** Asks first. */
  erase: () => void
}

export const backupFiles: BackupFiles | null = null
