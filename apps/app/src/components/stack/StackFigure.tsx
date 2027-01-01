import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Svg, { Defs, G, Image as SvgImage, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { AIR, IDLE, Mascot, MOOD, useTaps, type GearId, type Idle, type Play } from '../mascot'
import { STACK_MOTION as M } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { WIDE } from '../progress/liftArt'
import { MASCOT_FIGURE, type MascotPose } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import { MASCOT_LIGHT, MASCOT_SHADOW } from '../ui/objects/hues'
import { SoftEllipse } from '../ui/SoftEllipse'
import type { HighThing } from './heights'
import { OUTLINES, stepOf } from './outlines'
import { FEET, PLATE_PICTURE, stageOf, type Stage, type StageBox } from './stage'

const out = Easing.out(Easing.quad)
const into = Easing.in(Easing.quad)
const slide = Easing.out(Easing.cubic)
const STRETCH = 'none'
const DASH = [5, 5]
/** Between the stack and the thing beside it. */
const GAP = 12
/** The outline of the next thing runs on to the edge of the screen. */
const BLEED = 20
/** Further on the finish page, whose view shrinks. */
const BLEED_BOTH = 90
/** More plates than this are drawn as one column with their edges on it. */
const PICTURES = 20
const TEN = 10

// A new colour every ten plates, and the lit, middle and far side of each, from the plates' pictures.
const [BRIGHT, BLUE, DARK, VIOLET] = WIDE
const COLOURS = [BRIGHT, DARK, BLUE, VIOLET]
const SIDES = [
  ['rgb(27,140,147)', 'rgb(16,132,145)', 'rgb(29,150,162)', 'rgb(10,96,106)'],
  ['rgb(18,95,108)', 'rgb(10,91,107)', 'rgb(21,105,120)', 'rgb(5,62,74)'],
  ['rgb(58,80,143)', 'rgb(49,72,142)', 'rgb(63,86,158)', 'rgb(33,50,106)'],
  ['rgb(97,64,154)', 'rgb(87,55,152)', 'rgb(103,71,171)', 'rgb(60,36,112)'],
]
const colourOf = (i: number) => Math.floor(i / TEN) % COLOURS.length

const pictureTop = (stage: Stage, count: number) => stage.base - count * stage.pitch - stage.w * FEET

// The plates that lie still, as one picture.
function Pile({ stage, count, id }: { stage: Stage; count: number; id: string }) {
  const { w, pitch, base, cx } = stage
  if (!count) return null
  const left = cx - w / 2
  const h = w * PLATE_PICTURE
  const picture = (i: number) => <SvgImage key={i} href={COLOURS[colourOf(i)]} x={left} y={pictureTop(stage, i + 1)} width={w} height={h} preserveAspectRatio={STRETCH} />
  if (count <= PICTURES) return <>{Array.from({ length: count }, (_, i) => picture(i))}</>
  // The front edge of a plate: half an ellipse as flat as the picture's.
  const x = left + w * 0.012
  const across = w * 0.976
  const bend = w * 0.155
  const edge = (y: number) => `M${x} ${y}a${across / 2} ${bend} 0 0 0 ${across} 0`
  // The pictures' own plate stands so much lower than the number says, at its rim.
  const rim = (i: number) => base - i * pitch + w * 0.045
  const tens = Array.from({ length: Math.ceil((count - 1) / TEN) }, (_, i) => i)
  return (
    <>
      <Defs>
        {SIDES.map((c, i) => (
          <SvgGradient key={i} id={`${id}${i}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={c[3]} /><Stop offset="0.14" stopColor={c[0]} /><Stop offset="0.5" stopColor={c[1]} /><Stop offset="0.84" stopColor={c[2]} /><Stop offset="1" stopColor={c[3]} />
          </SvgGradient>
        ))}
      </Defs>
      {tens.map((ten) => {
        const from = ten * TEN
        const to = Math.min(count - 1, from + TEN)
        const every = pitch >= 2.4 ? 1 : 5
        const edges = Array.from({ length: to - from - 1 }, (_, i) => from + i + 1).filter((i) => i % every === 0)
        return (
          <G key={ten}>
            <Path d={`${edge(rim(from))}V${rim(to)}H${x}z`} fill={`url(#${id}${ten % SIDES.length})`} />
            <Path d={edges.map((i) => edge(rim(i))).join('')} fill="none" stroke={SIDES[ten % SIDES.length][3]} strokeWidth={Math.min(1.1, pitch * 0.3)} opacity={0.75} />
          </G>
        )
      })}
      {picture(count - 1)}
    </>
  )
}

function Outline({ thing, stage, x, faint, line, end }: { thing: HighThing; stage: Stage; x: number; faint?: boolean; line?: boolean; /** Where a step has to end. */ end?: number }) {
  const { colors, isDark } = useTheme()
  const { w, d, lines } = OUTLINES[thing.key]
  const { scale: s, base } = stage
  const wide = (faint ? 1.4 : 1.8) / s
  // The step is as long as there is room for, and ends in sight.
  const long = end !== undefined && thing.key === 'step' ? Math.min(w, (end - x) / s) : w
  const shape = long < w ? stepOf(long) : { d, lines }
  const top = base - thing.cm * s
  return (
    <G opacity={faint ? 0.4 : 1}>
      {line ? <Path d={`M${stage.cx - Math.max(stage.w, stage.figure) / 2 - 10} ${top}H${x}`} stroke={colors.txPrimary} strokeWidth={1.5} strokeDasharray={DASH} opacity={0.55} /> : null}
      <G transform={`translate(${x} ${base}) scale(${s} ${-s})`}>
        <Path d={shape.d} fill="#fff" fillOpacity={isDark ? 0.07 : 0.5} stroke={colors.txSecondary} strokeWidth={wide} strokeLinejoin="round" />
        {shape.lines ? <Path d={shape.lines} fill="none" stroke={colors.txSecondary} strokeWidth={wide * 0.75} strokeLinecap="round" strokeLinejoin="round" opacity={0.6} /> : null}
      </G>
    </G>
  )
}

interface Moves {
  /** The new plate: how far to the right, and how far above its place. */
  slid: SharedValue<number>
  lift: SharedValue<number>
  seen: SharedValue<number>
  air: SharedValue<number>
  squash: SharedValue<number>
  dip: SharedValue<number>
  turned: SharedValue<number>
  /** How high a move of his own has him, px. */
  own: SharedValue<number>
}

const BOX = StyleSheet.absoluteFill

// One view of it all: the ground, the thing passed and the next one, the plates and him.
function Scene({ stage, id, width, height, pose, gear, arriving, turns, both, alone, moves, onPicture, onReady, idle, play }: {
  idle: Idle; play: Play | null
  stage: Stage; id: string; width: number; height: number; pose: MascotPose; gear?: readonly GearId[]; arriving: boolean; turns: boolean; both: boolean; alone: boolean; moves: Moves; onPicture?: () => void; onReady?: () => void
}) {
  const { isDark, colors } = useTheme()
  const { slid, lift, seen, air, squash, dip, turned, own } = moves
  const { cx, w, figure, top, base, plates, last, next } = stage
  const box = MASCOT_FIGURE[pose]
  const light = MASCOT_LIGHT[isDark ? 'dark' : 'light']
  const shade = MASCOT_SHADOW[isDark ? 'dark' : 'light']

  const pileStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dip.value }] }))
  const plateStyle = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateX: slid.value }, { translateY: dip.value - lift.value }] }))
  const him = useAnimatedStyle(() => ({
    transform: [{ translateY: dip.value * (air.value > 0 ? 0 : 1) - air.value }, { scaleX: 1 + squash.value * 0.7 }, { scaleY: 1 - squash.value }],
  }))
  const shadow = useAnimatedStyle(() => {
    const up = (Math.max(0, air.value) + own.value) / figure
    // Fainter and smaller the higher he is.
    return { opacity: Math.max(0, 1 - up * 2.6), transform: [{ translateY: dip.value + Math.min(0, air.value) * -1 }, { scaleX: Math.max(0.5, 1 - up * 1.8) }] }
  })
  // Whole until the other pose covers it, or he would be glass for a moment.
  const before = useAnimatedStyle(() => ({ opacity: turned.value < 1 ? 1 : 0 }))
  const after = useAnimatedStyle(() => ({ opacity: turned.value }))

  const place = { position: 'absolute' as const, left: cx - box.feetCenter * figure, top: top - 0.945 * figure, width: figure, height: figure, transformOrigin: `${box.feetCenter * 100}% 94%` }
  const fill = { position: 'absolute' as const, width: '100%' as const, height: '100%' as const }
  const glow = Math.max(figure * 1.3, w * 1.1)
  const nextX = cx + w / 2 + GAP
  const lastW = last ? OUTLINES[last.key].w * stage.scale : 0
  const bleed = both ? BLEED_BOTH : BLEED
  return (
    <>
      {alone ? null : <Svg width={width + 2 * bleed} height={height} viewBox={`${-bleed} 0 ${width + 2 * bleed} ${height}`} style={{ position: 'absolute', left: -bleed, top: 0 }}>
        <Path d={`M${both ? -bleed : 0} ${base}H${width + bleed}`} stroke={colors.txSecondary} strokeWidth={1.2} opacity={0.35} />
        {both && last ? <Outline thing={last} stage={stage} x={Math.max(cx - w / 2 - GAP - lastW, -bleed - lastW * 0.4)} faint /> : null}
        {next ? <Outline thing={next} stage={stage} x={nextX} line end={width} /> : null}
      </Svg>}
      <SoftEllipse width={glow} height={glow} color={light.color} opacity={light.opacity} style={{ left: cx - glow / 2, top: top - figure * 0.45 - glow / 2 }} />
      <SoftEllipse width={w * 1.5} height={w * 0.5} color={shade.color} opacity={shade.lift + 0.15} style={{ left: cx - w * 0.75, top: base - w * 0.17 }} />
      <Animated.View style={[BOX, pileStyle]}>
        <Svg width={width} height={height}><Pile stage={stage} count={plates - (arriving ? 1 : 0)} id={id} /></Svg>
      </Animated.View>
      {arriving ? (
        <Animated.Image
          source={COLOURS[colourOf(plates - 1)]} fadeDuration={0} onLoad={onPicture} resizeMode="stretch"
          style={[{ position: 'absolute', left: cx - w / 2, top: pictureTop(stage, plates), width: w, height: w * PLATE_PICTURE }, plateStyle]}
        />
      ) : null}
      <Animated.View style={[BOX, shadow]}>
        <SoftEllipse width={figure * 0.56} height={figure * 0.12} color={shade.color} opacity={shade.lift + 0.2} style={{ left: cx - figure * 0.28, top: top - figure * 0.07 }} />
      </Animated.View>
      <Animated.View style={[place, him]}>
        {turns ? <Animated.View style={[fill, before]}><Mascot pose="mascotLookup" paused size={figure} gear={gear} /></Animated.View> : null}
        <Animated.View style={[fill, after]}><Mascot pose={pose} size={figure} gear={gear} onReady={onReady} idle={idle} play={play} air={both ? AIR.finish : alone || idle === IDLE.calm ? AIR.other : AIR.home} rise={own} mood={idle === IDLE.asleep ? MOOD.asleep : MOOD.awake} /></Animated.View>
      </Animated.View>
    </>
  )
}

/**
 * The stack with him on top, and the next thing he will be as high as. `drop`: its uppermost plate is
 * only now on its way, and he is still one lower. `hop`: a new number makes him jump once. `onLand`
 * comes with the plate, on the same frame as the haptic.
 */
export function StackFigure({ plates, box, id, pose, gear, seen = plates, drop = false, hop = 0, nod = 0, both = false, alone = false, still, label, onLand, onReady, idle = 'calm', play = null, jokes = false }: {
  /** What he does while nothing happens, and what he is asked to do. */
  idle?: Idle
  play?: Play | null
  /** A tap may be answered with a joke. */
  jokes?: boolean
  plates: number
  /** The number whose view this is, when it is already known to be higher. */
  seen?: number
  box: StageBox
  /** Tells two on one page apart. */
  id: string
  pose: MascotPose
  /** What he has on. */
  gear?: readonly GearId[]
  drop?: boolean
  hop?: number
  /** Goes up: he and the stack give a little, as under a weight. */
  nod?: number
  /** Also what he passed last, at his other side. */
  both?: boolean
  /** Nothing beside him and no ground: before there is anything to count. */
  alone?: boolean
  /** Less movement: it all stands as it ends, from the first frame, and there is no landing. */
  still: boolean
  label: string
  onLand?: () => void
  /** His picture is in. */
  onReady?: () => void
}) {
  const { width, height, cx, most } = box
  const falls = drop && plates > 0 && !still
  const here = useMemo(() => stageOf({ plates, seen: falls ? plates - 1 : seen, width, height, cx, most, alone }), [plates, seen, falls, width, height, cx, most, alone])
  const then = useMemo(() => stageOf({ plates, width, height, cx, most, alone }), [plates, width, height, cx, most, alone])
  const pulls = falls && then.next !== here.next
  const { figure, pitch, w } = here

  const slid = useSharedValue(falls ? width - cx + w : 0)
  const lift = useSharedValue(falls ? M.lift : 0)
  const visible = useSharedValue(falls ? 0 : 1)
  // Above his place on the stack as it will be, px; below it while he waits on the old top.
  const air = useSharedValue(falls ? -pitch : 0)
  const squash = useSharedValue(0)
  const dip = useSharedValue(0)
  const turned = useSharedValue(falls ? 0 : 1)
  const own = useSharedValue(0)
  const moves = { slid, lift, seen: visible, air, squash, dip, turned, own }
  const back = useSharedValue(0)

  const land = useCallback(() => { haptic.commit(); onLand?.() }, [onLand])
  const jump = useCallback((delay: number, over: number, { upMs, downMs, hangMs = 0 }: { upMs: number; downMs: number; hangMs?: number }) => {
    air.value = withDelay(delay + M.crouchMs, withSequence(withTiming(over, { duration: upMs, easing: out }), withDelay(hangMs, withTiming(0, { duration: downMs, easing: into }))))
    squash.value = withDelay(delay, withSequence(
      withTiming(M.crouch, { duration: M.crouchMs, easing: out }),
      withTiming(-M.stretch, { duration: upMs * 0.35 }),
      withTiming(0, { duration: upMs * 0.65 + hangMs }),
      withTiming(-M.stretch / 2, { duration: downMs, easing: into }),
      withTiming(M.squash, { duration: M.squashMs, easing: out }),
      withSpring(0, M.spring),
    ))
  }, [air, squash])

  // The pictures first: a plate that comes in late would leave him jumping for nothing.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 900)
    return () => clearTimeout(timer)
  }, [])
  const started = useRef(false)
  useEffect(() => {
    if (!falls || !ready || started.current) return
    started.current = true
    const landed = (done?: boolean) => {
      'worklet'
      if (done) scheduleOnRN(land)
    }
    const off = M.waitMs + M.crouchMs
    const lands = off + M.slideAfterMs + M.slideMs
    const down = off + M.upMs + M.hangMs + M.downMs
    visible.value = withDelay(off, withTiming(1, { duration: 40 }))
    slid.value = withDelay(off + M.slideAfterMs, withTiming(0, { duration: M.slideMs, easing: slide }, landed))
    lift.value = withDelay(lands - 90, withTiming(0, { duration: 90, easing: into }))
    jump(M.waitMs, figure * M.over, M)
    turned.value = withDelay(lands, withTiming(1, { duration: M.poseMs }))
    dip.value = withDelay(lands, withSequence(
      withTiming(M.dip, { duration: M.dipMs, easing: out }), withTiming(0, { duration: Math.max(1, down - lands - M.dipMs), easing: out }),
      withTiming(M.dipHim, { duration: M.dipMs, easing: out }), withSpring(0, M.dipSpring),
    ))
    if (pulls) back.value = withDelay(down + M.pull.waitMs, withTiming(1, { duration: M.pull.ms, easing: Easing.inOut(Easing.cubic) }))
  }, [falls, ready, pulls, land, jump, visible, slid, lift, turned, dip, figure, back])

  const hopped = useRef(hop)
  useEffect(() => {
    if (hop === hopped.current) return
    hopped.current = hop
    if (!still) jump(0, figure * M.home.over, M.home)
  }, [hop, still, jump, figure])

  const nodded = useRef(nod)
  useEffect(() => {
    if (nod === nodded.current) return
    nodded.current = nod
    // In the air he has nothing to give under.
    if (still || air.value !== 0) return
    dip.value = withSequence(withTiming(M.dip, { duration: M.dipMs, easing: out }), withSpring(0, M.dipSpring))
    squash.value = withSequence(withTiming(M.squash, { duration: M.squashMs, easing: out }), withSpring(0, M.spring))
  }, [nod, still, air, dip, squash])

  // Both views stand on the same spot of ground, so one runs into the other as it shrinks.
  const ratio = then.scale / here.scale
  const sinks = then.base - here.base
  const near = useAnimatedStyle(() => ({ opacity: 1 - Math.max(0, Math.min(1, back.value * 2 - 0.6)), transform: [{ translateY: sinks * back.value }, { scale: 1 + (ratio - 1) * back.value }] }))
  const far = useAnimatedStyle(() => ({ opacity: Math.min(1, back.value * 2.5), transform: [{ translateY: -sinks * (1 - back.value) }, { scale: 1 / ratio + (1 - 1 / ratio) * back.value }] }))
  const ground = (stage: Stage) => ({ transformOrigin: `${cx}px ${stage.base}px` })

  // A tap or the page: whichever asked last.
  const { reduced } = useMotion()
  const [tapped, tap] = useTaps(jokes && !reduced ? pose : undefined)
  const [asked, setAsked] = useState<Play | null>(play)
  useEffect(() => { if (play) setAsked(play) }, [play?.key, play?.move])
  useEffect(() => { if (tapped) setAsked(tapped) }, [tapped])

  const same = { width, height, pose, gear, both, alone, moves, idle, play: asked }
  return (
    <Pressable
      testID="stack-figure"
      accessibilityRole="image"
      accessibilityLabel={label}
      onPress={(e) => { if (!still && air.value === 0) tap(((e?.nativeEvent?.locationX ?? cx) - cx) / (figure / 3)) }}
      style={{ width, height }}
    >
      {pulls ? (
        <Animated.View style={[BOX, ground(then), far]} pointerEvents="none" {...HIDDEN}>
          <Scene {...same} stage={then} id={`${id}far`} arriving={false} turns={false} />
        </Animated.View>
      ) : null}
      <Animated.View style={[BOX, ground(here), near]} pointerEvents="none" {...HIDDEN}>
        <Scene {...same} stage={here} id={`${id}near`} arriving={falls} turns={falls} onPicture={() => setReady(true)} onReady={onReady} />
      </Animated.View>
    </Pressable>
  )
}
