import { useEffect, useRef, useState } from 'react'
import { Animated, Image, Platform, View } from 'react-native'
import { DURATION } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey } from '../ui/objects'
import { isObjectPreloaded } from './preloadArt'

// Every object is a rendered picture. While it loads, and if it is missing or fails, the row shows
// a neutral tile of the same size.
function Blank({ size }: { size: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 4, backgroundColor: 'rgba(127,127,127,0.12)' }} {...HIDDEN} />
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
  // As it was when this was first drawn: the preload may finish between then and the picture's own load,
  // and it would then never be faded in.
  const [cached] = useState(() => isObjectPreloaded(objectKey))
  if (source && !failed) return <ObjectImage source={source} size={size} cached={cached} onError={() => setFailed(true)} />
  return <Blank size={size} />
}
