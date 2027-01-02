import '@lyftr/shared/src/phone/marker'
import type { PhotoFiles } from '@lyftr/shared/src/phone/photos'
import { loadImageManipulator } from '../lib/photoModules'

// The photos of a person's own exercises, as files beside the phone's database and not in it: Android
// backs up no more than 25 MB of an app, and with pictures inside it would back up nothing. Android's
// rules (plugins/withPhoneBackup.js) leave this folder out; the account has the photos.
const DIR = 'lyftr-photos'
// The longest side of the small one: a row's tile is 56 points, 168 pixels on a sharp screen.
const THUMB_EDGE = 320

const fs = () => require('expo-file-system') as typeof import('expo-file-system')
const folder = () => new (fs().Directory)(fs().Paths.document, DIR)
const name = (id: string, size: 'thumb' | 'full') => (size === 'thumb' ? `${id}-thumb.jpg` : `${id}.jpg`)
const file = (id: string, size: 'thumb' | 'full') => new (fs().File)(folder(), name(id, size))

const ready = () => {
  const dir = folder()
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  return dir
}

const base64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error ?? new Error('read failed'))
  reader.readAsDataURL(blob)
})

// Put in place whole: what is there under its name can be shown.
const place = async (id: string, size: 'thumb' | 'full', write: (to: InstanceType<ReturnType<typeof fs>['File']>) => Promise<void> | void) => {
  const part = new (fs().File)(ready(), `${name(id, size)}.part`)
  if (part.exists) part.delete()
  try {
    await write(part)
    const to = file(id, size)
    if (to.exists) to.delete()
    await part.move(to)
  } catch (error) {
    try { if (part.exists) part.delete() } catch {}
    throw error
  }
}

const remove = (id: string) => {
  for (const size of ['full', 'thumb'] as const) {
    for (const at of [file(id, size), new (fs().File)(folder(), `${name(id, size)}.part`)]) if (at.exists) at.delete()
  }
}

export const photoFiles: PhotoFiles = {
  // `chosen` is what the picker made: a JPEG of its own, already small and without the camera's notes.
  add: async (id, chosen) => {
    const { uri } = chosen as { uri: string }
    try {
      await place(id, 'full', (to) => new (fs().File)(uri).copy(to))
      const { ImageManipulator, SaveFormat } = await loadImageManipulator()
      const context = ImageManipulator.manipulate(uri, { maxWidth: THUMB_EDGE, maxHeight: THUMB_EDGE })
      const image = await context.renderAsync()
      try {
        const small = new (fs().File)((await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG })).uri)
        await place(id, 'thumb', (to) => small.copy(to))
        small.delete()
      } finally {
        image.release()
        context.release()
      }
    } catch (error) {
      try { remove(id) } catch {}
      throw error
    }
  },
  keep: async (id, size, data) => {
    const text = await base64(data)
    await place(id, size, (to) => to.write(text, { encoding: 'base64' }))
  },
  find: async (id, size) => {
    const at = file(id, size)
    return at.exists ? at.uri : null
  },
  part: (id) => ({ uri: file(id, 'full').uri, name: 'photo.jpg', type: 'image/jpeg' }),
  remove: async (id) => remove(id),
  ids: async () => {
    const dir = folder()
    if (!dir.exists) return []
    return [...new Set(dir.list().flatMap((entry) => /^([0-9a-f]{32})(?:-thumb)?\.jpg(?:\.part)?$/.exec(entry.name)?.[1] ?? []))]
  },
  clear: async () => {
    const dir = folder()
    if (dir.exists) dir.delete()
    // What the picker and the scaling left in the app's cache: the photo as it was taken, place and all.
    // The system empties it too, so a failure here keeps nobody from signing out.
    for (const made of ['ImagePicker', 'ImageManipulator']) {
      const left = new (fs().Directory)(fs().Paths.cache, made)
      try { if (left.exists) left.delete() } catch {}
    }
  },
}
