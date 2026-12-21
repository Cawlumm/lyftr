import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { Image, Platform, StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { usePathname } from 'expo-router'
import { MASCOT_MOTION as M } from '../../theme/lyftrMotion'
import { useMotion } from '../../lib/useMotion'
import { BRAND_IMAGES } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'

type Node = ComponentRef<typeof View>
type HomeId = 'hero' | 'corner'
/** Where he stands on a screen: the square of his picture in the stage, and how solid he is there. */
interface Home {
  x: number
  y: number
  size: number
  opacity: number
}
interface Mascot {
  register: (id: HomeId, node: RefObject<Node | null>, opacity: number) => () => void
  /** The home he is on his way to: its own picture stays out of sight until he lands on it. */
  bound: SharedValue<string>
  /** Where he is as a screen opens; null when it is the first one. */
  from: () => HomeId | null
}
const MascotContext = createContext<Mascot | null>(null)
export const useMascotStage = () => useContext(MascotContext)

// His largest size on any screen: he is only ever drawn smaller, so he stays sharp.
const SIZE = 440

// One mascot for the signed-out screens. Each screen draws him where he stands and says so
// (useMascotHome); between two screens this one picture carries him over everything, and hands over
// to the screen's own when he lands, so there he scrolls with the page like anything else.
export function MascotStage({ children }: { children: ReactNode }) {
  const { reduced } = useMotion()
  const welcome = usePathname() === '/welcome'
  const root = useRef<Node>(null)
  const homes = useRef(new Map<HomeId, { node: RefObject<Node | null>; opacity: number }>()).current
  const at = useRef<{ id: HomeId; home: Home } | null>(null)
  const here = useRef<HomeId>(welcome ? 'hero' : 'corner')
  here.current = welcome ? 'hero' : 'corner'

  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const scale = useSharedValue(1)
  const lean = useSharedValue(0)
  const opacity = useSharedValue(0)
  const bound = useSharedValue('')

  const measure = useCallback((id: HomeId): Home | null => {
    const h = homes.get(id)
    const n = (h?.node.current as { getBoundingClientRect?: () => DOMRect } | null | undefined)?.getBoundingClientRect?.()
    const r = (root.current as { getBoundingClientRect?: () => DOMRect } | null)?.getBoundingClientRect?.()
    return h && n && r && n.width > 0 ? { x: n.x - r.x + n.width / 2, y: n.y - r.y + n.height / 2, size: n.width, opacity: h.opacity } : null
  }, [homes])

  const settle = useCallback(() => {
    const id = here.current
    const to = measure(id)
    if (!to) return
    const was = at.current
    at.current = { id, home: to }
    if (!was || was.id === id || reduced) return
    // Swiping back on iOS has already shown Welcome with him on it.
    if (id === 'hero' && Platform.OS === 'ios') return
    // Turned round on the way, he carries on from where he is.
    if (bound.value === '') {
      const from = measure(was.id) ?? was.home
      opacity.value = from.opacity
      x.value = from.x
      y.value = from.y
      scale.value = from.size / SIZE
    }
    bound.value = id
    opacity.value = withTiming(to.opacity, { duration: 200 })
    x.value = withSpring(to.x, M.x)
    scale.value = withSpring(to.size / SIZE, M.scale)
    lean.value = withSequence(withTiming(id === 'hero' ? -M.leanDeg : M.leanDeg, { duration: M.leanMs, easing: Easing.out(Easing.cubic) }), withSpring(0, M.leanSpring))
    y.value = withSpring(to.y, M.y, (done) => {
      'worklet'
      if (!done) return
      bound.value = ''
      opacity.value = 0
    })
  }, [measure, reduced, x, y, scale, lean, opacity, bound])

  // Whichever comes last, the address or the screen with his place on it, sets him off.
  useEffect(settle, [welcome, settle])
  const value = useMemo<Mascot>(
    () => ({
      bound,
      from: () => at.current?.id ?? null,
      register: (id, node, solid) => {
        const home = { node, opacity: solid }
        homes.set(id, home)
        settle()
        return () => {
          if (homes.get(id) === home) homes.delete(id)
        }
      },
    }),
    [bound, homes, settle],
  )

  const style = useAnimatedStyle(() => ({
    opacity: bound.value === '' ? 0 : opacity.value,
    transform: [{ translateX: x.value - SIZE / 2 }, { translateY: y.value - SIZE / 2 }, { rotate: `${lean.value}deg` }, { scale: scale.value }],
  }))
  return (
    <MascotContext.Provider value={value}>
      <View ref={root} collapsable={false} style={{ flex: 1 }}>
        {children}
        <View style={StyleSheet.absoluteFill} pointerEvents="none" {...HIDDEN}>
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE }, style]}>
            <Image source={BRAND_IMAGES.mascotBuddy} style={{ width: SIZE, height: SIZE }} resizeMode="contain" />
          </Animated.View>
        </View>
      </View>
    </MascotContext.Provider>
  )
}

/** Marks the square his picture fills on a screen. Put `ref` on it and `style` on the picture. */
export function useMascotHome(id: HomeId, opacity = 1) {
  const stage = useMascotStage()
  const ref = useRef<Node>(null)
  const register = stage?.register
  const bound = stage?.bound
  useLayoutEffect(() => register?.(id, ref, opacity), [register, id, opacity])
  const style = useAnimatedStyle(() => ({ opacity: bound?.value === id ? 0 : opacity }))
  return { ref, style }
}
