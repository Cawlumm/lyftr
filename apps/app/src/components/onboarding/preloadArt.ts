import { Asset } from 'expo-asset'
import { Image, Platform } from 'react-native'
import type { ImageSourcePropType } from 'react-native'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey } from '../ui/objects'
import { PLATE_FACES } from './barArt'

// Warms the image cache for the onboarding art so a screen opens with its pictures already
// drawn. Where assets are fetched (Metro in dev, files beside the web bundle) a cold picture is
// a network round trip per file; in a store build they are in the binary and this is a no-op.
// One promise per picture, never rejects: a picture that fails to warm just loads when drawn.

const pending = new Map<string, Promise<boolean>>()
const warm = new Set<string>()
// Web: a decoded picture kept alive by nothing is dropped from the browser's memory cache, so the
// elements that warmed them are held for the session (a dozen small files).
const held: unknown[] = []

function uriOf(source: ImageSourcePropType): string | null {
  const uri = typeof source === 'number' ? Asset.fromModule(source).uri : (source as { uri?: string }).uri
  if (!uri) return null
  // Native bundled assets resolve to a resource name, not a URL: nothing to fetch. On web every asset is a file.
  return Platform.OS === 'web' || /^https?:/.test(uri) ? uri : null
}

function fetchOne(source: ImageSourcePropType, uri: string): Promise<boolean> {
  const viaImage = () =>
    new Promise<boolean>((resolve) => {
      const img = new (globalThis as unknown as { Image: new () => { onload: () => void; onerror: () => void; src: string } }).Image()
      img.onload = () => resolve(true)
      img.onerror = () => resolve(false)
      held.push(img)
      img.src = uri
    })
  if (Platform.OS === 'web') return viaImage()
  // Expo Go: the dev server answers `no-store`, so iOS throws a prefetched picture away. A downloaded
  // asset is drawn from its file. A store build never gets here (see uriOf).
  if (typeof source === 'number') return Asset.fromModule(source).downloadAsync().then(() => true)
  return Image.prefetch(uri)
}

function preloadOne(id: string, source: ImageSourcePropType | undefined): Promise<boolean> {
  const hit = pending.get(id)
  if (hit) return hit
  const p = (async () => {
    try {
      const uri = source ? uriOf(source) : null
      if (!source || !uri) return true
      const ok = await fetchOne(source, uri)
      if (ok) warm.add(id)
      return ok
    } catch (err) {
      if (__DEV__) console.warn('preloadArt', id, err)
      return false
    }
  })()
  pending.set(id, p)
  return p
}

/** True once this object's picture has finished warming, so it can draw with no fade. */
export function isObjectPreloaded(key: ObjectKey): boolean {
  return warm.has(`object:${key}`)
}

export async function preloadObjects(keys: readonly ObjectKey[]): Promise<void> {
  await Promise.all([...new Set(keys)].map((k) => preloadOne(`object:${k}`, OBJECT_IMAGES[k])))
}

/** Any set of pictures, `name` telling it from the others. */
export async function preloadPictures(name: string, sources: readonly ImageSourcePropType[]): Promise<void> {
  await Promise.all(sources.map((src, i) => preloadOne(`${name}:${i}`, src)))
}

export const preloadPlates = () => preloadPictures('plate', PLATE_FACES)

/** Test seam: forget what has been warmed. */
export function resetPreloadArt(): void {
  pending.clear()
  held.length = 0
  warm.clear()
}
