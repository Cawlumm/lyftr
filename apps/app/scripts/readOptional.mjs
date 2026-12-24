// A file that may not be there, read in one step. Asking first and reading after lets the file change
// in between (CodeQL js/file-system-race).
import { readFileSync } from 'node:fs'

/** The file's text, or its bytes with no encoding; undefined when there is no such file. */
export function readOptional(path, encoding) {
  try {
    return readFileSync(path, encoding)
  } catch (e) {
    if (e.code === 'ENOENT') return undefined
    throw e
  }
}
