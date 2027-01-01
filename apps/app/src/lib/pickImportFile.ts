import { Platform } from 'react-native'
import { File } from 'expo-file-system'
import { IMPORT_MAX_BYTES, importFileTooLarge } from '@lyftr/shared'
import { loadDocumentPicker } from './documentModules'
import { fileText } from './fileText'
import type { PickedFile, PickOptions } from './importFile'

export type { ImportFile } from './importFile'

// Native half; pickImportFile.web.ts is the browser's. Resolves null when the person cancels, and
// rejects (readable by apiErrorMessage) for a file known to be over the server's limit.
export async function pickImportFile({ maxBytes, tooLarge }: Omit<PickOptions, 'accept'> = { maxBytes: IMPORT_MAX_BYTES, tooLarge: importFileTooLarge }): Promise<PickedFile | null> {
  const picker = await loadDocumentPicker()
  // '*/*' on purpose: Android providers report a CSV as text/comma-separated-values, text/plain
  // or application/octet-stream, and a narrower filter greys the file out. The server decides
  // what is readable.
  // Android is read in place: the provider's content:// URI uploads as it is, and a cache copy
  // there is one expo-file-system may refuse to delete (Expo Go keeps the picker's cache outside the
  // scope it lets the app write, so the copy stayed forever). iOS needs the copy to read the file.
  const copy = Platform.OS !== 'android'
  const res = await picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: copy, multiple: false })
  const asset = res.canceled ? null : res.assets?.[0]
  if (!asset) return null
  const dispose = () => {
    if (!copy) return
    try { new File(asset.uri).delete() } catch { /* already gone */ }
  }
  const size = typeof asset.size === 'number' ? asset.size : null
  if (size !== null && size > maxBytes) {
    dispose()
    throw tooLarge()
  }
  return { part: { uri: asset.uri, name: asset.name, type: 'text/csv' }, name: asset.name, size, body: () => fileText(asset.uri, (step, error) => console.warn(`[import] ${step} failed:`, String(error))), dispose }
}
