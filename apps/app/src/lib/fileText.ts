import { File } from 'expo-file-system'

// A picked file's text. On Android it is read where it lies: the picker's own copy is in a cache
// that Expo Go does not let the app open. The older module is a second way to the same bytes.
export async function fileText(uri: string, warn: (step: string, error: unknown) => void): Promise<string> {
  try {
    return await new File(uri).text()
  } catch (error) {
    warn('read', error)
  }
  try {
    const legacy = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')
    return await legacy.readAsStringAsync(uri)
  } catch (error) {
    warn('read again', error)
    throw Object.assign(new Error('the file could not be read'), { backupReason: 'unread', cause: error })
  }
}
