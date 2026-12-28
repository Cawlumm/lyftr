import { useRef, useState } from 'react'
import { useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'

/** Making the phone's backup file: to the share sheet, or `here` into a folder. Each success is told
 *  to `made`. */
export function useSaveCopy(made?: () => Promise<void> | void) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const [savedHere, setSavedHere] = useState(false)
  const saving = useRef(false)

  const save = async (here = false) => {
    if (saving.current) return
    saving.current = true
    setFailed(false)
    setSavedHere(false)
    try {
      if (here) setSavedHere(await backupFiles!.saveHere!())
      else await backupFiles!.save(t('backup.shareTitle'))
      await made?.()
    } catch {
      setFailed(true)
    } finally {
      saving.current = false
    }
  }

  return { save, failed, savedHere }
}
