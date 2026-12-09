import { File } from 'expo-file-system'
import { IMPORT_MAX_BYTES, importFileTooLarge } from '@lyftr/shared'
import { loadDocumentPicker } from './documentModules'
import type { ImportFile } from './importFile'

export type { ImportFile } from './importFile'

// Native half; pickImportFile.web.ts is the browser's. Resolves null when the person cancels, and
// rejects (readable by apiErrorMessage) for a file known to be over the server's limit.
export async function pickImportFile(): Promise<ImportFile | null> {
  const picker = await loadDocumentPicker()
  // '*/*' on purpose: Android providers report a CSV as text/comma-separated-values, text/plain
  // or application/octet-stream, and a narrower filter greys the file out. The server decides
  // what is readable.
  const res = await picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false })
  const asset = res.canceled ? null : res.assets?.[0]
  if (!asset) return null
  const dispose = () => {
    try { new File(asset.uri).delete() } catch { /* already gone */ }
  }
  const size = typeof asset.size === 'number' ? asset.size : null
  if (size !== null && size > IMPORT_MAX_BYTES) {
    dispose()
    throw importFileTooLarge()
  }
  return { part: { uri: asset.uri, name: asset.name, type: 'text/csv' }, name: asset.name, size, dispose }
}
