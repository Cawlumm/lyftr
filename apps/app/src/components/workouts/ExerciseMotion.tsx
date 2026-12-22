import { useCallback, useEffect, useState } from 'react'
import { AppState, Image, Pressable, StyleSheet, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { Pause, Play } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { DURATION, EASING, PHOTO_LOOP } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'

interface Props {
  /** The start of the movement, or an own photo. Undefined while an own photo is still loading. */
  source?: { uri?: string }
  /** The catalog's picture of the movement's end; without it the picture is a still. */
  endUrl?: string
  onError: () => void
  /** The picture's box: its size, corners and ground. */
  className: string
}

// An exercise's large picture: it fades between the start and end of the movement. The first
// picture shows as it always did; the second is asked for only once the first is in, and nothing
// moves until both are. A second picture that never comes leaves the still.
export function ExerciseMotion(props: Props) {
  // Another exercise starts over: nothing loaded, not paused.
  return <Picture key={props.source?.uri ?? ''} {...props} />
}

function Picture({ source, endUrl, onError, className }: Props) {
  const [loaded, setLoaded] = useState(false)
  return (
    <View className={`overflow-hidden ${className}`}>
      <Image testID="exercise-picture" source={source} onLoad={() => setLoaded(true)} onError={onError} resizeMode="cover" className="h-full w-full" />
      {endUrl && loaded ? <EndFrame key={endUrl} url={endUrl} /> : null}
    </View>
  )
}

/** False while this screen is behind another or the app is in the background. */
function useInFront() {
  const [focused, setFocused] = useState(true)
  useFocusEffect(useCallback(() => {
    setFocused(true)
    return () => setFocused(false)
  }, []))
  const [active, setActive] = useState(() => AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state !== 'background'))
    return () => sub.remove()
  }, [])
  return focused && active
}

function EndFrame({ url }: { url: string }) {
  const { t } = useTranslation()
  const { reduced } = useMotion()
  const inFront = useInFront()
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [paused, setPaused] = useState(false)
  // Reduce Motion only: which of the two stills is shown.
  const [atEnd, setAtEnd] = useState(false)
  const opacity = useSharedValue(0)
  const moving = ready && !reduced && !paused && inFront

  useEffect(() => {
    if (!moving) return
    const from = Math.round(opacity.value)
    const to = (value: number) => withDelay(PHOTO_LOOP.hold, withTiming(value, { duration: PHOTO_LOOP.fade, easing: EASING.standard }))
    opacity.value = withRepeat(withSequence(to(1 - from), to(from)), -1)
    return () => {
      cancelAnimation(opacity)
      // Stops on one picture, never on a mix of the two.
      opacity.value = withTiming(Math.round(opacity.value), { duration: DURATION.fast })
    }
  }, [moving, opacity])

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  if (failed) return null

  const label = reduced
    ? t(atEnd ? 'exercises.motion.showStart' : 'exercises.motion.showEnd')
    : t(paused ? 'exercises.motion.play' : 'exercises.motion.pause')
  const Icon = paused ? Play : Pause
  return (
    <>
      {/* One picture to a screen reader: the button below is all it hears. */}
      <Animated.View style={[StyleSheet.absoluteFill, reduced ? { opacity: atEnd ? 1 : 0 } : style]} pointerEvents="none" aria-hidden>
        <Image testID="exercise-picture-end" source={{ uri: url }} onLoad={() => setReady(true)} onError={() => setFailed(true)} resizeMode="cover" className="h-full w-full" />
      </Animated.View>
      {ready ? (
        // The whole picture is the target.
        <Pressable
          onPress={() => (reduced ? setAtEnd((v) => !v) : setPaused((v) => !v))}
          accessibilityRole="button"
          accessibilityLabel={label}
          style={StyleSheet.absoluteFill}
          className={interactive('', { inset: true })}
        >
          <View className="absolute bottom-3 right-3 h-8 min-w-8 items-center justify-center rounded-full bg-black/55 px-2">
            {reduced
              ? <AppText variant="caption" style={{ color: '#ffffff' }}>{`${atEnd ? 2 : 1}/2`}</AppText>
              : <Icon size={14} color="#ffffff" />}
          </View>
        </Pressable>
      ) : null}
    </>
  )
}
