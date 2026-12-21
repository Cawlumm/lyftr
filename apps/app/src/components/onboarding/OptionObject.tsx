import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { Animated, Image, Platform } from 'react-native'
import { DURATION } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey, ObjectProps } from '../ui/objects'

// The clay objects load on first draw, so their SVG stays out of the entry bundle. Each key
// gets one lazy component, made once. A rendered picture wins when one exists for the key; the
// SVG is what shows when there is none or it fails to load.
const cache = new Map<ObjectKey, ComponentType<ObjectProps>>()

function lazyObject(key: ObjectKey): ComponentType<ObjectProps> {
  let C = cache.get(key)
  if (!C) {
    C = lazy(() => import('../ui/objects').then((m) => ({ default: m.OBJECTS[key] })))
    cache.set(key, C)
  }
  return C
}

const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }

function ObjectImage({ source, size, onError }: { source: NonNullable<(typeof OBJECT_IMAGES)[ObjectKey]>; size: number; onError: () => void }) {
  const { reduced } = useMotion()
  const opacity = useRef(new Animated.Value(reduced ? 1 : 0)).current
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!loaded || reduced) {
      if (reduced) opacity.setValue(1)
      return
    }
    Animated.timing(opacity, { toValue: 1, duration: DURATION.base, useNativeDriver: Platform.OS !== 'web' }).start()
  }, [loaded, reduced, opacity])

  return (
    <Animated.View style={{ width: size, height: size, opacity }} {...HIDDEN}>
      <Image
        testID="option-object-image"
        source={source}
        style={{ width: size, height: size }}
        resizeMode="contain"
        onLoad={() => setLoaded(true)}
        onError={onError}
      />
    </Animated.View>
  )
}

export function OptionObject({ objectKey, size }: { objectKey: ObjectKey; size: number }) {
  const [failed, setFailed] = useState(false)
  const source = OBJECT_IMAGES[objectKey]
  if (source && !failed) return <ObjectImage source={source} size={size} onError={() => setFailed(true)} />
  const C = lazyObject(objectKey)
  return (
    <Suspense fallback={null}>
      <C size={size} />
    </Suspense>
  )
}
