// A picked file, ready to be a multipart part. `part` is a { uri, name, type } descriptor on
// native and the File itself on web. `dispose` releases the app's own copy; call it when the
// file is no longer needed (importDraft.clear does).
export interface ImportFile {
  part: unknown
  name: string
  /** Bytes, or null when the platform does not say. */
  size: number | null
  dispose: () => void
}
