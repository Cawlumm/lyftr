import { useMemo, useRef, useState } from 'react'
import { Image, StyleSheet, type ImageSourcePropType } from 'react-native'
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { haptic } from '../../../lib/haptics'
import { ENTRANCE_MOTION as M } from '../../../theme/lyftrMotion'
import { preloadFirstStepArt } from '../../onboarding/preloadSteps'
import { BRAND_IMAGES, MASCOT_FIGURE } from '../../ui/brand'
import { MASCOT_DUST, MASCOT_SHADOW } from '../../ui/objects/hues'
import { SoftEllipse } from '../../ui/SoftEllipse'
import { ENTRANCE, ENTRANCE_SHEETS } from './entranceData'
import { ENTRANCE_EVENTS as E } from './entranceEvents'
import { DEPTH, offsetAt, PATH, lineAt, valueAt } from './pose'
import { through } from './reactions'

export interface EntranceShowProps {
  /** The side of the still picture, px. */
  size: number
  isDark: boolean
  clock: SharedValue<number>
  /** He fades in: the screen goes on past the column he comes in from the side of. */
  fade: boolean
  onReady: (offset: typeof offsetAt) => void
}

const { ground: [GX, GY], pieces: PIECES, frames: FRAMES, sheets: SHEETS, slots: SLOTS, foot: FOOT, shadow: SHADOW, skid: SKID } = ENTRANCE
const TIMES = FRAMES.map((f) => f[0])
const RUN = 0
// The shadow's height for its width, as under him at rest.
const FLAT = 0.16
// The width of the shadow at rest, in the data's own shares: its last key.
const SHADOW_W = SHADOW[SHADOW.length - 1][2]

/** How a window the size of the still, and the sheet inside it, are moved to show one piece. */
function place(piece: readonly number[], size: number) {
  const [sheet, x, y, w, h, l, t, density = SHEETS[sheet][2]] = piece
  const W = w / density
  const H = h / density
  const base = size / SHEETS[sheet][2]
  // Sheet px on screen for this piece, against the sheet's own; then undone for the window's own stretch.
  const r = SHEETS[sheet][2] / density
  return [(l / density) * size, (t / density) * size, W, H, (-x * base * r) / W, (-y * base * r) / H, r / W, r / H] as const
}

/** A view that shows one piece of a sheet at a time: its own window, the sheet moved about inside. */
function Window({ sheet, size, rects, frame, opacity, onLoad }: { sheet: number; size: number; rects: (ReturnType<typeof place> | null)[]; frame: SharedValue<number>; opacity?: SharedValue<number>; onLoad: () => void }) {
  const window = useAnimatedStyle(() => {
    const r = rects[frame.value]
    if (!r) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { scaleX: 1 }, { scaleY: 1 }] }
    return { opacity: opacity ? opacity.value : 1, transform: [{ translateX: r[0] }, { translateY: r[1] }, { scaleX: r[2] }, { scaleY: r[3] }] }
  }, [rects])
  const inside = useAnimatedStyle(() => {
    const r = rects[frame.value]
    return { transform: [{ translateX: r ? r[4] : 0 }, { translateY: r ? r[5] : 0 }, { scaleX: r ? r[6] : 1 }, { scaleY: r ? r[7] : 1 }] }
  }, [rects])
  const [w, h, density] = SHEETS[sheet]
  return (
    <Animated.View style={[styles.window, { width: size, height: size }, window]}>
      <Animated.View style={[styles.topLeft, { width: (w * size) / density, height: (h * size) / density }, inside]}>
        <Image testID="entrance-picture" source={ENTRANCE_SHEETS[sheet]} onLoad={onLoad} fadeDuration={0} resizeMode="stretch" resizeMethod="scale" style={{ width: '100%', height: '100%' }} />
      </Animated.View>
    </Animated.View>
  )
}

interface Puff {
  at: number
  x: number
  y: number
  to: number
  alpha: number
}
/** The dust, placed in the still's shares: where each puff starts, which way it goes, how thick. */
function dust(): { behind: Puff[]; ahead: Puff[] } {
  const { land, trail, spray } = M.dust
  const floor = (up: number) => GY - up
  const landUp = (1 - valueAt(PATH.size, E.landMs)) * DEPTH
  const landX = GX + valueAt(PATH.x, E.landMs)
  const puff = (at: number, x: number, up: number, side: number, how: { out: number; drift: number; alpha: number }): Puff => ({ at, x: x + side * how.out, y: floor(up), to: side * how.drift, alpha: how.alpha })
  const sliding = SKID.slice(0, -1)
  return {
    behind: [puff(E.landMs, landX, landUp, -1, land), puff(E.landMs, landX, landUp, 1, land), ...sliding.map(([at, near, , up]) => puff(at, GX + near, up, -1, trail))],
    ahead: sliding.filter((_, i) => i % 2 === 0).map(([at, , far, up]) => puff(at, GX + far, up, 1, spray)),
  }
}

function Dust({ puff, size, clock, color, opacity }: { puff: Puff; size: number; clock: SharedValue<number>; color: string; opacity: number }) {
  const { lifeMs, risePx, w: [w0, w1], h: [h0, h1] } = M.dust
  const w = w1 * size
  const h = h1 * size
  const style = useAnimatedStyle(() => {
    const u = through(clock.value, puff.at, lifeMs)
    const g = 1 - (1 - u) * (1 - u)
    return {
      opacity: u > 0 ? puff.alpha * (1 - u) : 0,
      transform: [{ translateX: puff.to * size * g }, { translateY: -risePx * g }, { scaleX: (w0 + (w1 - w0) * g) / w1 }, { scaleY: (h0 + (h1 - h0) * g) / h1 }],
    }
  })
  return (
    <Animated.View style={[styles.free, { left: puff.x * size - w / 2, top: puff.y * size - h / 2, width: w, height: h }, style]}>
      <SoftEllipse width={w} height={h} color={color} opacity={opacity} />
    </Animated.View>
  )
}

/**
 * The buddy's entrance, over the square his still picture fills: pieces of two sheets, moved by the
 * clock. Nothing renders again as it plays, but once to let the run sheet go. Only the start waits:
 * `onReady` once every picture in it is there.
 */
export function EntranceShow({ size, isDark, clock, fade, onReady }: EntranceShowProps) {
  const frame = useDerivedValue(() => {
    const t = clock.value
    if (t < 0) return -1
    let i = 0
    while (i + 1 < TIMES.length && t >= TIMES[i + 1]) i++
    return i
  })
  const still = useDerivedValue(() => (clock.value >= E.stillMs ? 1 : 0))

  // Per sheet, one window for each piece a picture can have of it at once, with where it goes in every
  // picture; and one for the shadow painted under his feet.
  const { windows, footRects, puffs } = useMemo(() => {
    const windows = SLOTS.map((count, sheet) =>
      Array.from({ length: count }, (_, slot) =>
        FRAMES.map(([, list]) => {
          const piece = list.filter((i) => PIECES[i][0] === sheet)[slot]
          return piece === undefined ? null : place(PIECES[piece], size)
        }),
      ),
    )
    const foot = place(PIECES[FOOT.piece], size)
    return { windows, footRects: FRAMES.map(([, list]) => (list.length ? foot : null)), puffs: dust() }
  }, [size])

  // Each picture says it is there, by number: one that says so twice counts once.
  const have = useRef(new Set<number>())
  const wanted = SLOTS[0] + SLOTS[1] + 2
  const loaded = (picture: number) => () => {
    have.current.add(picture)
    if (have.current.size !== wanted) return
    onReady(offsetAt)
    // The next screen's pictures load behind him, after his own.
    preloadFirstStepArt()
  }
  const [run, setRun] = useState(true)
  useAnimatedReaction(
    () => clock.value >= ENTRANCE.dropRunMs,
    (past, was) => {
      if (past && !was) scheduleOnRN(setRun, false)
    },
  )
  // A tap as he lands and as the skid stops. Walking away jumps the clock past the end, which is neither.
  useAnimatedReaction(
    () => clock.value,
    (t, was) => {
      if (was === null || t >= E.stillMs) return
      if ((was < E.landMs && t >= E.landMs) || (was < E.stopMs && t >= E.stopMs)) scheduleOnRN(haptic.tap)
    },
  )

  const whole = useAnimatedStyle(() => ({ opacity: !fade ? 1 : Math.max(0, Math.min(1, clock.value / M.fadeInMs)) }))
  const him = useAnimatedStyle(() => {
    const t = clock.value
    const k = valueAt(PATH.size, t)
    const turn = valueAt(PATH.turn, t)
    const q = valueAt(PATH.squash, t)
    const pivot = (turn > 0 ? 0.2 : turn < 0 ? -0.2 : 0) * k * size
    return {
      transform: [
        { translateX: valueAt(PATH.x, t) * size },
        { translateY: -(valueAt(PATH.up, t) + (1 - k) * DEPTH) * size },
        { translateX: pivot },
        { rotate: `${turn}deg` },
        { translateX: -pivot },
        { scaleX: k * (1 + q * 0.7) },
        { scaleY: k * (1 - q) },
      ],
    }
  })
  const under = useAnimatedStyle(() => {
    const t = clock.value
    const k = valueAt(PATH.size, t)
    return { transform: [{ translateX: valueAt(PATH.x, t) * size }, { translateY: -(1 - k) * DEPTH * size }, { scale: k }] }
  })
  const footShown = useDerivedValue(() => (valueAt(PATH.up, clock.value) > 0.001 ? 0 : clock.value < FOOT.fade[0][0] ? 0 : lineAt(FOOT.fade, clock.value, 1)))
  const shadow = MASCOT_SHADOW[isDark ? 'dark' : 'light']
  const shadowW = size * MASCOT_FIGURE.mascotBuddy.feetWidth * 1.7
  const shadowH = shadowW * FLAT
  const ground = useAnimatedStyle(() => {
    const t = clock.value
    const scale = lineAt(SHADOW, t, 2) / SHADOW_W
    return {
      opacity: t < 0 ? 0 : lineAt(SHADOW, t, 3),
      transform: [{ translateX: lineAt(SHADOW, t, 1) * size }, { translateY: -(1 - valueAt(PATH.size, t)) * DEPTH * size }, { scale }],
    }
  })
  const stood = useAnimatedStyle(() => ({ opacity: still.value }))
  const feet = `${GX * 100}% ${GY * 100}%`
  const specks = MASCOT_DUST[isDark ? 'dark' : 'light']

  return (
    <Animated.View testID="welcome-entrance" pointerEvents="none" style={[StyleSheet.absoluteFill, whole]}>
      <Animated.View style={[styles.free, { left: size * GX - shadowW / 2, top: size * GY - shadowH * 0.6, width: shadowW, height: shadowH }, ground]}>
        <SoftEllipse width={shadowW} height={shadowH} color={shadow.color} opacity={shadow.welcome} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: feet }, under]}>
        <Window sheet={FOOT_SHEET} size={size} rects={footRects} frame={frame} opacity={footShown} onLoad={loaded(wanted - 2)} />
      </Animated.View>
      {puffs.behind.map((p, i) => <Dust key={i} puff={p} size={size} clock={clock} color={specks.color} opacity={specks.opacity} />)}
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: feet }, him]}>
        {windows.map((slots, sheet) =>
          sheet === RUN && !run ? null : slots.map((rects, slot) => <Window key={`${sheet}.${slot}`} sheet={sheet} size={size} rects={rects} frame={frame} onLoad={loaded(SLOTS.slice(0, sheet).reduce((a, b) => a + b, 0) + slot)} />),
        )}
        <Animated.Image testID="entrance-picture" source={BRAND_IMAGES.mascotBuddy as ImageSourcePropType} onLoad={loaded(wanted - 1)} fadeDuration={0} resizeMode="contain" style={[styles.window, { width: size, height: size }, stood]} />
      </Animated.View>
      {puffs.ahead.map((p, i) => <Dust key={i} puff={p} size={size} clock={clock} color={specks.color} opacity={specks.opacity} />)}
    </Animated.View>
  )
}

const FOOT_SHEET = PIECES[FOOT.piece][0]
const styles = StyleSheet.create({
  window: { position: 'absolute', left: 0, top: 0, overflow: 'hidden', transformOrigin: 'left top' },
  free: { position: 'absolute' },
  topLeft: { position: 'absolute', left: 0, top: 0, transformOrigin: 'left top' },
})
