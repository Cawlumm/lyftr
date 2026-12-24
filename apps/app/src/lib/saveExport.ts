import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

export interface ExportFile {
  text: string
  fileName: string
  mimeType: string
}

// Native half; saveExport.web.ts is the browser's. The text goes to a file in the cache and the
// OS share sheet takes it from there ("Save to Files", mail, a drive), which is the only way off
// a phone: there is no download folder to write to.
export async function saveExport(file: ExportFile, opts: { dialogTitle: string }): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing is not available on this device')
  const target = new File(Paths.cache, file.fileName)
  target.create({ overwrite: true })
  try {
    await target.write(file.text)
    await Sharing.shareAsync(target.uri, {
      mimeType: file.mimeType,
      dialogTitle: opts.dialogTitle,
      UTI: file.mimeType === 'text/csv' ? 'public.comma-separated-values-text' : 'public.json',
    })
  } finally {
    // The export is the person's whole history; it should not sit in the cache after they chose
    // where it goes.
    try { target.delete() } catch { /* already gone */ }
  }
}
