import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { backupFiles } from '../../lib/backupFiles'
import { phoneAccount } from '../../lib/phoneAccount'

// What the account says of its copy. It is often known only after Home is in sight.
const useAccountCopy = phoneAccount
  ? () => phoneAccount!.use((s) => `${s.isHydrated} ${s.session} ${s.at} ${s.refused} ${s.problem}`)
  : () => ''

/** Whether a backup is due. No answer is no reminder. */
export const backupDue = (): Promise<boolean> => backupFiles?.due().catch(() => false) ?? Promise.resolve(false)

/** The same for Home; null until the phone has said. */
export function useBackupDue(onPhone: boolean): boolean | null {
  const [due, setDue] = useState<boolean | null>(null)
  const copy = useAccountCopy()
  useFocusEffect(useCallback(() => {
    let gone = false
    void backupDue().then((yes) => { if (!gone) setDue(yes) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again when the account's word changes
  }, [copy]))
  return onPhone && backupFiles ? due : false
}
