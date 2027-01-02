// The web holds nothing that could be backed up (BackupReminder.web.tsx).
export const backupDue = (): Promise<boolean> => Promise.resolve(false)

export function useBackupDue(_onPhone: boolean): boolean | null {
  return false
}
