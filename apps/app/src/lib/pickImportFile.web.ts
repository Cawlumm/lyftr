import { IMPORT_MAX_BYTES, importFileTooLarge } from '@lyftr/shared'
import type { ImportFile } from './importFile'

export type { ImportFile } from './importFile'

// The browser's own dialog gives the page focus back when it closes. A `change` that follows does
// so within a moment; if none has by then the person cancelled.
const CANCEL_GRACE_MS = 1000

// Browser half: a hidden file input made on demand. Resolves null on cancel, so no promise is left
// pending: by the input's `cancel` event, and, for browsers that do not send one, by the window
// regaining focus with no change after a short grace.
export function pickImportFile(): Promise<ImportFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.csv,text/csv'
    input.style.display = 'none'
    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false
    const finish = () => {
      settled = true
      clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
      input.remove()
    }
    const cancel = () => {
      if (settled) return
      finish()
      resolve(null)
    }
    function onFocus() {
      clearTimeout(timer)
      timer = setTimeout(cancel, CANCEL_GRACE_MS)
    }
    input.addEventListener('change', () => {
      if (settled) return
      const file = input.files?.[0]
      finish()
      if (!file) return resolve(null)
      if (file.size > IMPORT_MAX_BYTES) return reject(importFileTooLarge())
      resolve({ part: file, name: file.name, size: file.size, dispose: () => {} })
    })
    input.addEventListener('cancel', cancel)
    window.addEventListener('focus', onFocus)
    document.body.appendChild(input)
    input.click()
  })
}
