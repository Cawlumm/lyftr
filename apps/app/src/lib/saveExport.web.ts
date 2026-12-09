export interface ExportFile {
  text: string
  fileName: string
  mimeType: string
}

export async function saveExport(file: ExportFile, _opts?: { dialogTitle: string }): Promise<void> {
  const url = URL.createObjectURL(new Blob([file.text], { type: `${file.mimeType};charset=utf-8` }))
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = file.fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    // The download has started by the time click() returns; revoking later keeps Safari happy.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
