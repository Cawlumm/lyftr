import { IMPORT_MAX_BYTES, importFileTooLarge } from '@lyftr/shared'
import type { ImportFile } from './importFile'

export type { ImportFile } from './importFile'

// Browser half: a hidden file input made on demand. Resolves null on cancel (the input's `cancel`
// event) so no promise is left pending.
export function pickImportFile(): Promise<ImportFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.csv,text/csv'
    input.style.display = 'none'
    const done = () => input.remove()
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      done()
      if (!file) return resolve(null)
      if (file.size > IMPORT_MAX_BYTES) return reject(importFileTooLarge())
      resolve({ part: file, name: file.name, size: file.size, dispose: () => {} })
    })
    input.addEventListener('cancel', () => {
      done()
      resolve(null)
    })
    document.body.appendChild(input)
    input.click()
  })
}
