import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { Animated, Image, Platform, View } from 'react-native'
import { DURATION } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey, ObjectProps } from '../ui/objects'
import { isObjectPreloaded } from './preloadArt'

// The clay objects load on first draw, so their SVG stays out of the entry bundle. Each key
// gets one lazy component, made once. A rendered picture wins when one exists for the key; the
// SVG is what shows when there is none or it fails to load.
// An image-only key has no SVG: if its picture is missing the row shows a neutral tile.
function Blank({ size = 96 }: ObjectProps) {
  return <View style={{ width: size, height: size, borderRadius: size / 4, backgroundColor: 'rgba(127,127,127,0.12)' }} {...HIDDEN} />
}

const cache = new Map<ObjectKey, ComponentType<ObjectProps>>()

function lazyObject(key: ObjectKey): ComponentType<ObjectProps> {
  let C = cache.get(key)
  if (!C) {
    C = lazy(() => import('../ui/objects').then((m) => ({ default: m.OBJECTS[key] ?? Blank })))
    cache.set(key, C)
  }
  return C
}

const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }

function ObjectImage({ source, size, cached, onError }: { source: NonNullable<(typeof OBJECT_IMAGES)[ObjectKey]>; size: number; cached: boolean; onError: () => void }) {
  const { reduced } = useMotion()
  const opacity = useRef(new Animated.Value(reduced || cached ? 1 : 0)).current
  const [loaded, setLoaded] = useState(cached)
  const [settled, setSettled] = useState(cached)

  useEffect(() => {
    if (cached || !loaded) return
    if (reduced) {
      opacity.setValue(1)
      setSettled(true)
      return
    }
    Animated.timing(opacity, { toValue: 1, duration: DURATION.base, useNativeDriver: Platform.OS !== 'web' }).start(() => setSettled(true))
  }, [loaded, reduced, cached, opacity])

  return (
    <View style={{ width: size, height: size }} {...HIDDEN}>
      {settled ? null : <Blank size={size} />}
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, opacity }}>
        <Image
          testID="option-object-image"
          source={source}
          style={{ width: size, height: size }}
          resizeMode="contain"
          onLoad={() => setLoaded(true)}
          onError={onError}
        />
      </Animated.View>
    </View>
  )
}

export function OptionObject({ objectKey, size }: { objectKey: ObjectKey; size: number }) {
  const [failed, setFailed] = useState(false)
  const source = OBJECT_IMAGES[objectKey]
  if (source && !failed) return <ObjectImage source={source} size={size} cached={isObjectPreloaded(objectKey)} onError={() => setFailed(true)} />
  const C = lazyObject(objectKey)
  return (
    <Suspense fallback={null}>
      <C size={size} />
    </Suspense>
  )
}
