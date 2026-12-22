import { useCallback, useEffect, useState } from 'react'
import { AppState, Image, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { Pause, Play } from '../ui/icons'
import { interactive } from '../ui/interaction'
import { DURATION, EASING, PHOTO_LOOP } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { MOTION_SKY } from '../ui/objects/hues'

interface Props {
  /** The start of the movement, or an own photo. Undefined while an own photo is still loading. */
  source?: { uri?: string }
  /** The catalog's picture of the movement's end; without it the picture is a still. */
  endUrl?: string
  onError: () => void
  /** The picture's box: its size, corners and ground. */
  className: string
  /** Lies in the sky: its colours, and top and bottom running out into the page (How to). */
  sky?: boolean
  /** Only moves, with no button of its own: a small picture inside something that is pressed. */
  quiet?: boolean
  /** In the sky's colours but with its own edges: a card in a sheet. */
  framed?: boolean
}

const BLEND: ViewStyle | undefined = MOTION_SKY.tint ? { mixBlendMode: 'luminosity' } : undefined
const MASK = 'linear-gradient(transparent, #000 13%, #000 83%, transparent)'

// An exercise's large picture: it fades between the start and end of the movement. The first
// picture shows as it always did; the second is asked for only once the first is in, and nothing
// moves until both are. A second picture that never comes leaves the still.
export function ExerciseMotion(props: Props) {
  // Another exercise starts over: nothing loaded, not paused.
  return <Picture key={props.source?.uri ?? ''} {...props} />
}

function Picture({ source, endUrl, onError, className, sky, quiet, framed }: Props) {
  const [loaded, setLoaded] = useState(false)
  const { isDark, colors } = useTheme()
  const light = MOTION_SKY[isDark ? 'dark' : 'light']
  const web = Platform.OS === 'web'
  // The browser can mask the picture away; native fades it under the sky's colour instead.
  // A small or framed picture keeps its edges; only the one lying in the page fades into it.
  const fades = !quiet && !framed
  const box = sky ? { isolation: 'isolate' as const, ...(web && fades ? { maskImage: MASK, WebkitMaskImage: MASK } : {}) } : undefined
  const over = sky ? (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: light.gloss }]} />
      {web || !fades ? null : (
        <>
          <LinearGradient colors={[light.fade[0], `${light.fade[0]}00`]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '13%' }} />
          <LinearGradient colors={[`${light.fade[1]}00`, light.fade[1]]} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '17%' }} />
        </>
      )}
    </View>
  ) : null
  return (
    <View testID={sky ? 'exercise-motion-sky' : undefined} className={`overflow-hidden ${className}`} style={box as ViewStyle}>
      {sky && MOTION_SKY.tint ? <LinearGradient colors={light.sky} style={StyleSheet.absoluteFill} /> : null}
      <View className="h-full w-full" style={sky ? BLEND : undefined}>
        <Image testID="exercise-picture" source={source} onLoad={() => setLoaded(true)} onError={onError} resizeMode="cover" className="h-full w-full" />
      </View>
      {endUrl && loaded ? <EndFrame key={endUrl} url={endUrl} sky={sky} over={over} badge={sky ? { backgroundColor: light.badge } : undefined} low={!fades} ink={sky ? colors.txPrimary : '#ffffff'} quiet={quiet} /> : over}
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

function EndFrame({ url, sky, over, badge, ink, quiet, low }: { url: string; sky?: boolean; over: React.ReactNode; badge?: ViewStyle; ink: string; quiet?: boolean; low?: boolean }) {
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
  if (failed) return over

  const label = reduced
    ? t(atEnd ? 'exercises.motion.showStart' : 'exercises.motion.showEnd')
    : t(paused ? 'exercises.motion.play' : 'exercises.motion.pause')
  const Icon = paused ? Play : Pause
  return (
    <>
      {/* One picture to a screen reader: the button below is all it hears. */}
      <Animated.View style={[StyleSheet.absoluteFill, sky ? BLEND : undefined, reduced ? { opacity: atEnd ? 1 : 0 } : style]} pointerEvents="none" aria-hidden>
        <Image testID="exercise-picture-end" source={{ uri: url }} onLoad={() => setReady(true)} onError={() => setFailed(true)} resizeMode="cover" className="h-full w-full" />
      </Animated.View>
      {over}
      {ready && !quiet ? (
        // The whole picture is the target.
        <Pressable
          onPress={() => (reduced ? setAtEnd((v) => !v) : setPaused((v) => !v))}
          accessibilityRole="button"
          accessibilityLabel={label}
          style={StyleSheet.absoluteFill}
          className={interactive('', { inset: true })}
        >
          {/* Above where the sky's picture fades out. */}
          <View className={`absolute right-3 min-w-8 items-center justify-center rounded-full px-2 ${sky ? `${low ? 'bottom-3' : 'bottom-10'} h-9 min-w-9` : 'bottom-3 h-8 bg-black/55'}`} style={badge}>
            {reduced
              ? <AppText variant="caption" style={{ color: ink }}>{`${atEnd ? 2 : 1}/2`}</AppText>
              : <Icon size={14} color={ink} />}
          </View>
        </Pressable>
      ) : null}
    </>
  )
}
