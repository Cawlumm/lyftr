import { lazy, Suspense, type ComponentType } from 'react'
import type { ObjectKey, ObjectProps } from '../ui/objects'

// The clay objects load on first draw, so their SVG stays out of the entry bundle. Each key
// gets one lazy component, made once.
const cache = new Map<ObjectKey, ComponentType<ObjectProps>>()

function lazyObject(key: ObjectKey): ComponentType<ObjectProps> {
  let C = cache.get(key)
  if (!C) {
    C = lazy(() => import('../ui/objects').then((m) => ({ default: m.OBJECTS[key] })))
    cache.set(key, C)
  }
  return C
}

export function OptionObject({ objectKey, size }: { objectKey: ObjectKey; size: number }) {
  const C = lazyObject(objectKey)
  return (
    <Suspense fallback={null}>
      <C size={size} />
    </Suspense>
  )
}
