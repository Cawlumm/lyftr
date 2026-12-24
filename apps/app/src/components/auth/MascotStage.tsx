import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { Image, Platform, StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { usePathname } from 'expo-router'
import { MASCOT_MOTION as M } from '../../theme/lyftrMotion'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useMotion } from '../../lib/useMotion'
import { BRAND_IMAGES } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import type { Offset } from './entrance/useEntrance'

type Node = ComponentRef<typeof View>
type HomeId = 'hero' | 'corner'
/** Where he stands on a screen: the square of his picture in the stage, and how solid he is there. */
interface Home {
  x: number
  y: number
  size: number
  opacity: number
}
interface Place {
  node: RefObject<Node | null>
  opacity: number
  /** A screen he is about to walk to opens without him, so he is never there twice. */
  expected: SharedValue<boolean>
  /** Asked as he sets off from here: where he is, if not at rest in his place. */
  leave?: () => Offset | null
}
interface Mascot {
  register: (id: HomeId, home: Place) => () => void
  /** The home he is on his way to: its own picture stays out of sight until he lands on it. */
  bound: SharedValue<string>
  /** Where he is as a screen opens; null when it is the first one. */
  from: () => HomeId | null
  /** The home of the screen on show. */
  here: () => HomeId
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
  const { lg } = useBreakpoint()
  const root = useRef<Node>(null)
  const homes = useRef(new Map<HomeId, Place>()).current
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
    const was = at.current
    const leaves = was !== null && was.id !== id
    // Turned round on the way, he carries on from where he is.
    if (leaves && bound.value === '') {
      const from = measure(was.id) ?? was.home
      const off = homes.get(was.id)?.leave?.()
      opacity.value = from.opacity
      x.value = from.x + (off ? off.x * from.size : 0)
      y.value = from.y + (off ? off.y * from.size : 0)
      scale.value = (from.size * (off ? off.k : 1)) / SIZE
    }
    if (!to) {
      // The next screen is not here yet (its code is still coming): he waits where he stands. The
      // wide layout has no place for him, so there he does not.
      if (leaves && !lg) bound.value = 'waiting'
      return
    }
    at.current = { id, home: to }
    const place = homes.get(id)
    // Swiping back on iOS has already shown Welcome with him on it.
    if (!leaves || reduced || (id === 'hero' && Platform.OS === 'ios')) {
      if (bound.value !== id) bound.value = ''
      if (place) place.expected.value = false
      return
    }
    bound.value = id
    if (place) place.expected.value = false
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
  }, [homes, measure, reduced, lg, x, y, scale, lean, opacity, bound])

  // Whichever comes last, the address or the screen with his place on it, sets him off.
  useEffect(settle, [welcome, settle])
  const value = useMemo<Mascot>(
    () => ({
      bound,
      from: () => at.current?.id ?? null,
      here: () => here.current,
      register: (id, home) => {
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
        {/* Clipped at the window: his picture is wider than a phone, and must not make the page scroll. */}
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none" {...HIDDEN}>
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE }, style]}>
            <Image source={BRAND_IMAGES.mascotBuddy} style={{ width: SIZE, height: SIZE }} resizeMode="contain" />
          </Animated.View>
        </View>
      </View>
    </MascotContext.Provider>
  )
}

/**
 * Marks the square his picture fills on a screen. Put `ref` on it and `style` on the picture. `landed`
 * goes from 0 to 1 once he stands there, for a home that then shows him in another pose: it is 0
 * again as soon as he sets off.
 */
export function useMascotHome(id: HomeId, opacity = 1, leaving?: Place['leave']) {
  const { reduced } = useMotion()
  const stage = useMascotStage()
  const ref = useRef<Node>(null)
  const register = stage?.register
  const bound = stage?.bound
  const from = stage?.from() ?? null
  const expected = useSharedValue(from !== null && from !== id && !reduced)
  useLayoutEffect(() => {
    const leave = register?.(id, { node: ref, opacity, expected, leave: leaving })
    // Whatever happens to the walk, he is on the screen in the end.
    const sure = setTimeout(() => {
      expected.value = false
    }, 400)
    return () => {
      clearTimeout(sure)
      leave?.()
    }
  }, [register, id, opacity, expected, leaving])
  const style = useAnimatedStyle(() => ({ opacity: bound?.value === id || expected.value ? 0 : opacity }))
  const landed = useSharedValue(from !== null && from !== id && !reduced ? 0 : 1)
  useAnimatedReaction(
    () => (bound ? bound.value !== '' : false) || expected.value,
    (away) => {
      landed.value = away ? 0 : reduced ? 1 : withTiming(1, { duration: M.swapMs })
    },
  )
  return { ref, style, landed }
}
