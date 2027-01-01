import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Image, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withRepeat, withSequence, withTiming, type SharedValue } from 'react-native-reanimated'
import { MASCOT_FIGURE, type MascotPose } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import { placeFrames, pupilShift, type Face, type Layer } from './art'
import { MASCOT_ART } from './art.generated'
import { attention } from './attention'
import { dress, type GearId } from './gear'
import { MASCOT_GEAR } from './gear.generated'
import { fidgetWait, pickFidget, type Idle, type Mood } from './mood'
import { AIR, frameAt, heightScale, jump, LAND_MS, MOVES, sample, type Move, type MoveName, type Pose } from './moves'
import { baseOf, gearOver, nameOf } from './pictures'
import { HURRY, trackFor, type Track } from './track'
import { useAlive } from './useAlive'

/** A move asked for from outside. A new `key` plays it again. */
export interface Play {
  move: MoveName
  /** A drawn joke instead of the move, by its name in the art. */
  joke?: string
  key: number | string
  /** Which side its looking is at, -1 to 1: the side he was touched on. */
  toward?: number
}

interface Props {
  /** The picture he stands in; one place, one pose. */
  pose: MascotPose
  /** Side of his square picture. */
  size: number
  /** What he does while nothing happens. */
  idle?: Idle
  mood?: Mood
  play?: Play | null
  /** What he has on. A thing that is not drawn for his picture, or for a whole movement, is left off all of it. */
  gear?: readonly GearId[]
  /** Looks where the sign-in fields are typed, and shuts his eyes for a password. */
  follow?: boolean
  paused?: boolean
  /** The highest he may go here, shares of his picture (moves.AIR). */
  air?: number
  /** Kept at how high he is, px, for a shadow on the ground. */
  rise?: SharedValue<number>
  style?: StyleProp<ViewStyle>
  onLoad?: () => void
  /** He stands there with all he has on. */
  onReady?: () => void
  testID?: string
}

/** Drawn pictures not in by now: the movement goes without them. */
const LOAD_MS = 600
/** A joke is many pictures, asked for only now, and there is no joke without them. */
const JOKE_LOAD_MS = 4000
const EYES: Record<string, Layer> = { half: 'eyes-half', closed: 'eyes-closed', happy: 'eyes-happy', open: 'eyes-open' }

function Patch({ layer, face, size, is }: { layer: Layer; face: Face; size: number; is: SharedValue<Record<string, boolean>> }) {
  const art = face.layers[layer]!
  const style = useAnimatedStyle(() => ({ opacity: is.value[layer] ? 1 : 0 }))
  return <Animated.Image testID={`mascot-face-${layer}`} source={art.src} fadeDuration={0} style={[box(art.box, size), style]} />
}

// A pupil or a brow: it moves over the patch that takes its place away.
function Part({ layer, face, size, now }: { layer: 'pupil-r' | 'pupil-l' | 'brow-r' | 'brow-l'; face: Face; size: number; now: SharedValue<Pose> }) {
  const art = face.layers[layer]!
  const eye = layer.startsWith('pupil')
  const side = layer.endsWith('r') ? 1 : -1
  const [rx, ry] = face.reach
  const [left, up, right, down] = face.room ?? [-rx, -ry, rx, ry]
  const style = useAnimatedStyle(() => {
    const p = now.value
    if (eye) return { opacity: (p.x || p.y) && !p.eyes ? 1 : 0, transform: [{ translateX: pupilShift(p.x, left, right) * size }, { translateY: pupilShift(p.y, up, down) * size }, { rotate: '0deg' }] }
    return { opacity: p.brow || p.tilt ? 1 : 0, transform: [{ translateX: 0 }, { translateY: -p.brow * 0.022 * size }, { rotate: `${side * p.tilt * 12}deg` }] }
  })
  return <Animated.Image testID={`mascot-face-${layer}`} source={art.src} fadeDuration={0} style={[box(art.box, size), style]} />
}

const box = ([x, y, w, h]: readonly number[], size: number) => ({ position: 'absolute' as const, left: x * size, top: y * size, width: w * size, height: h * size })

function Frame({ index, same, source, up, bare, id = `mascot-frame-${index}`, onLoad, style }: { index: number; same: SharedValue<readonly number[]>; source: number; up: SharedValue<number>; bare?: SharedValue<boolean>; id?: string; onLoad: () => void; style: ViewStyle }) {
  const shown = useAnimatedStyle(() => ({ opacity: (same.value[up.value] ?? up.value) === index && !bare?.value ? 1 : 0 }))
  return <Animated.Image testID={id} source={source} fadeDuration={0} onLoad={onLoad} style={[style as object, shown]} />
}

const NOTHING: readonly GearId[] = []

/** Every gear picture the movement would show is in; false when one of its frames has nothing drawn for one of them. */
function dressed(track: Track, worn: readonly GearId[], in_: Set<number>): boolean {
  return track.shots.every(({ name, i }) => dress(MASCOT_GEAR.moves[name]?.[i], worn, MASCOT_GEAR.order)?.every((p) => in_.has(p)) ?? false)
}
/** How many different pictures it puts up. */
const pictures = (track: Track) => track.same.filter((first, i) => first === i).length
/** Everything the movement will show is in: his own pictures, and the gear where all of it is drawn. */
function ready(track: Track, loaded: { in: Set<number>; gear: Set<number> }, worn: readonly GearId[]): boolean {
  const gearless = track.shots.some(({ name, i }) => !dress(MASCOT_GEAR.moves[name]?.[i], worn, MASCOT_GEAR.order))
  return loaded.in.size === pictures(track) && (gearless || dressed(track, worn, loaded.gear))
}

/**
 * The one character, everywhere he is drawn. A still picture of his pose with his face laid over it in
 * pieces, so he can blink, look and answer without a loop; drawn movements play on top of that. With
 * reduced motion he is the picture, with his eyes shut where the mood asks for it.
 */
export function Mascot({ pose, size, idle = 'calm', mood = 'awake', play, gear = NOTHING, follow = false, paused, air = AIR.other, rise, style, onLoad, onReady, testID }: Props) {
  const name = nameOf(pose)
  const face: Face | undefined = MASCOT_ART.faces[name]
  const alive = useAlive(paused)
  const figure = MASCOT_FIGURE[pose]

  const clock = useSharedValue(-1)
  const move = useSharedValue<Move | null>(null)
  const toward = useSharedValue(1)
  const breath = useSharedValue(0)
  const [drawn, setDrawn] = useState<Track | null>(null)
  const frameMs = useSharedValue<readonly number[]>([])
  const frameSame = useSharedValue<readonly number[]>([])
  // A joke's own lift for each picture; empty for any other movement.
  const carried = useSharedValue<readonly number[]>([])
  const joking = useRef(false)
  const airFrom = useSharedValue(0)
  const airTo = useSharedValue(0)
  const scale = useSharedValue(1)
  const lead = useSharedValue(0)
  // The pictures that are in, what waits for them, and the movement being played.
  const loaded = useRef({ key: '', in: new Set<number>(), gear: new Set<number>() })
  // Read by the movement's start, which must not be a new one each time a list of the same things comes.
  const worn = useRef(gear)
  worn.current = gear
  // The movement under way has nothing drawn for something he wears: he has it off until it is over.
  const bare = useSharedValue(false)
  const [baseIn, setBaseIn] = useState(new Set<number>())
  const waiting = useRef<{ track: Track; go: () => void } | null>(null)
  // The movement whose pictures follow the clock. One on the screen before that stays unseen while he is put away.
  const follows = useRef('')
  const playing = useRef(0)
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(later.current), [])

  const start = useCallback((next: Move, track: Track | null) => {
    waiting.current = null
    bare.value = !!track && worn.current.length > 0 && !dressed(track, worn.current, loaded.current.gear)
    frameMs.value = track ? track.ms : []
    frameSame.value = track ? track.same : []
    carried.value = track?.joke ? track.lift : []
    joking.current = !!track?.joke
    airFrom.value = track?.air?.[0] ?? 0
    airTo.value = track?.air?.[1] ?? 0
    scale.value = heightScale(next, air)
    lead.value = track ? track.lead : 0
    move.value = next
    const drawnMs = track ? track.ms.reduce((a, b) => a + b, 0) : 0
    const total = Math.max(next.ms + lead.value, drawnMs, track?.air ? track.air[1] + LAND_MS : 0)
    playing.current = track ? Date.now() + drawnMs : 0
    cancelAnimation(clock)
    clock.value = 0
    clock.value = withSequence(withTiming(total, { duration: total, easing: Easing.linear }), withTiming(-1, { duration: 0 }))
  }, [clock, move, frameMs, frameSame, carried, airFrom, airTo, scale, lead, air, bare])

  const begin = useCallback((which: MoveName, joke?: string) => {
    const track = MASCOT_ART.cuts[name] ? trackFor([joke ?? (MOVES[which] as Move).frames], name, MASCOT_ART.frames) : null
    const next: Move = joke ? { ms: track?.ms.reduce((a, b) => a + b, 0) ?? 0 } : MOVES[which]
    if (joke && !track) return
    if (!track) {
      start(next, null)
      return
    }
    const go = () => start(next, track)
    if (loaded.current.key !== track.key) loaded.current = { key: track.key, in: new Set(), gear: new Set() }
    if (follows.current === track.key && ready(track, loaded.current, worn.current)) {
      go()
      return
    }
    // Not before all of them are in: one that is late would be a jump. Those that never come are done without.
    waiting.current = { track, go }
    setDrawn(track)
    clearTimeout(later.current)
    // Gear that is not in by now is left off; his own pictures not in, and there is no drawn movement.
    later.current = setTimeout(() => { if (waiting.current) start(next, follows.current === track.key && loaded.current.in.size === pictures(track) ? track : null) }, joke ? JOKE_LOAD_MS : LOAD_MS)
  }, [name, start])

  const run = useCallback((which: MoveName, joke?: string) => {
    const left = playing.current - Date.now()
    // A joke is told to its end: a tap or a fidget in the middle of it is let go by.
    if (joking.current && (left > 0 || waiting.current)) return
    clearTimeout(later.current)
    waiting.current = null
    joking.current = !!joke
    if (left <= 0) {
      begin(which, joke)
      return
    }
    // Part way through a drawn movement: the rest of it goes by fast, back to where he stood, and then the new one.
    const fast = Math.min(HURRY.mostMs, left / HURRY.times)
    const end = frameMs.value.reduce((a, b) => a + b, 0)
    cancelAnimation(clock)
    clock.value = withSequence(withTiming(end, { duration: fast, easing: Easing.linear }), withTiming(-1, { duration: 0 }))
    later.current = setTimeout(() => { playing.current = 0; begin(which, joke) }, fast)
  }, [begin, clock, frameMs])

  const goWhenReady = useCallback((key: string) => {
    const wait = waiting.current
    if (follows.current === key && wait?.track.key === key && ready(wait.track, loaded.current, worn.current)) wait.go()
  }, [])
  const load = useCallback((key: string, i: number, onGear = false) => {
    if (loaded.current.key !== key) return
    loaded.current[onGear ? 'gear' : 'in'].add(i)
    goWhenReady(key)
  }, [goWhenReady])
  // Runs after the same of every picture in it, which is where each begins to follow the clock.
  useEffect(() => {
    follows.current = alive && drawn ? drawn.key : ''
    if (follows.current) goWhenReady(follows.current)
  }, [alive, drawn, goWhenReady])
  const up = useDerivedValue(() => frameAt(frameMs.value, clock.value))

  // Asked from outside.
  const asked = play ? `${play.move}:${play.key}` : ''
  const heard = useRef('')
  useEffect(() => {
    // Coming back to the screen does not tell it again.
    if (!play || !alive || heard.current === asked) return
    heard.current = asked
    toward.value = play.toward ?? 1
    run(play.move, play.joke)
    // Once for each ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, alive])

  // While nothing happens: a fidget after an uneven wait, and a slow breath under it all.
  const busy = useRef(0)
  useEffect(() => {
    if (!alive) {
      cancelAnimation(clock)
      cancelAnimation(breath)
      clock.value = -1
      breath.value = 0
      playing.current = 0
      waiting.current = null
      joking.current = false
      loaded.current = { key: '', in: new Set(), gear: new Set() }
      // Left in, they would load as he comes back with nobody counting, and the next time they are asked for never be in.
      setDrawn(null)
      clearTimeout(later.current)
      return
    }
    const slow = mood === 'asleep' || idle === 'asleep'
    const ease = Easing.inOut(Easing.sin)
    const breathe = (ms: number) => withTiming(1, { duration: ms, easing: ease })
    const out = (ms: number) => withTiming(0, { duration: ms, easing: ease })
    // Two breaths of different lengths, so the eye finds no beat.
    breath.value = withRepeat(withSequence(breathe(slow ? 2200 : 1500), out(slow ? 2600 : 1800), breathe(slow ? 1900 : 1200), out(slow ? 2300 : 1500)), -1)
    let last: MoveName | null = null
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(() => {
        const which = pickFidget(slow ? 'asleep' : idle, Math.random(), last)
        if (which && Date.now() >= busy.current && Date.now() >= playing.current) {
          last = which
          toward.value = 1
          run(which)
        }
        next()
      }, fidgetWait(Math.random()))
    }
    if (idle !== 'none') next()
    return () => clearTimeout(timer)
  }, [alive, idle, mood, breath, clock, run, toward])

  // A move asked for is left to finish before a fidget comes.
  useEffect(() => {
    if (play) busy.current = Date.now() + MOVES[play.move].ms + 1500
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])

  const now = useDerivedValue((): Pose => {
    // The movement's own time starts where the way there ends.
    const p = sample(move.value, clock.value - lead.value)
    p.x *= toward.value
    if (follow && alive && attention.on.value) {
      p.x = attention.x.value
      p.y = 1
    }
    // An eye is round: both at their most would put the pupil outside its corner.
    const far = Math.hypot(p.x, p.y)
    if (far > 1) {
      p.x /= far
      p.y /= far
    }
    return p
  })
  const layers = useDerivedValue(() => {
    const p = now.value
    const shy = follow ? attention.shy.value : 0
    const eyes = shy === 1 || mood === 'shy' ? 'closed' : shy === 2 || mood === 'peek' ? 'half' : p.eyes || (mood === 'asleep' ? 'closed' : '')
    const is: Record<string, boolean> = {}
    if (eyes) is[EYES[eyes]] = true
    else if (p.x || p.y) is['eyes-blank'] = is['eyes-rim'] = true
    if (p.brow || p.tilt) is['brows-blank'] = true
    if (p.mouth) is[`mouth-${p.mouth}`] = true
    return is
  })
  // Where the pictures leave the ground, the jump is drawn by one curve; otherwise by the move's own keys.
  const off = useDerivedValue(() => {
    if (carried.value.length) return { lift: carried.value[frameAt(frameMs.value, clock.value)] ?? 0, squash: 0 }
    if (airTo.value > 0 && clock.value >= 0) {
      const j = jump(clock.value, airFrom.value, airTo.value)
      return { lift: j.up * air, squash: j.squash }
    }
    return { lift: now.value.lift * scale.value, squash: now.value.squash }
  })
  useAnimatedReaction(() => off.value.lift * size, (px) => {
    if (rise) rise.value = px
  })
  const body = useAnimatedStyle(() => {
    const { lift, squash: own } = off.value
    const squash = own - breath.value * 0.014
    return { transform: [{ translateY: -lift * size }, { rotate: `${now.value.lean}deg` }, { scaleX: 1 + squash * 0.7 }, { scaleY: 1 - squash }] }
  })
  // The pictures of a movement have the face in them: the pieces are put away while one is up.
  const still = useAnimatedStyle(() => ({ opacity: up.value < 0 ? 1 : 0 }))

  const overBase = gearOver(pose, gear)
  // All of it at once, not one thing after another.
  const baseReady = overBase.every((p) => baseIn.has(p))
  const [ownIn, setOwnIn] = useState(false)
  const whole = ownIn && baseReady
  useEffect(() => {
    if (whole) onReady?.()
    // Once, however often the caller makes its function anew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whole])
  const gearUp = useAnimatedStyle(() => ({ opacity: baseReady && !(bare.value && clock.value >= 0) ? 1 : 0 }))
  // The headband is cut out round his brows where they rest.
  const banded = gear.includes('headband') && overBase.length > 0

  const source = baseOf(pose)
  const fill = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size }
  const has = (l: Layer) => !!face?.layers[l]
  const fixed: Layer | null = mood === 'shy' || mood === 'asleep' ? 'eyes-closed' : mood === 'peek' ? 'eyes-half' : null
  const cut = MASCOT_ART.cuts[name]

  const picture = (
    <Animated.View style={[{ width: size, height: size, transformOrigin: `${figure.feetCenter * 100}% ${figure.bottom * 100}%` }, body]} {...HIDDEN}>
      <Animated.View style={[fill, still]}>
        <Image testID={testID} source={source} fadeDuration={0} onLoad={() => { setOwnIn(true); onLoad?.() }} resizeMode="contain" style={fill} />
        {!face ? null : alive || follow ? (
          <>
            {/* From below: the whites, the pupils, the felt round the eyes so a pupil slides under it, the lids. */}
            {has('eyes-blank') ? <Patch layer="eyes-blank" face={face} size={size} is={layers} /> : null}
            {has('eyes-blank') ? (['pupil-r', 'pupil-l'] as const).filter(has).map((l) => <Part key={l} layer={l} face={face} size={size} now={now} />) : null}
            {has('eyes-rim') ? <Patch layer="eyes-rim" face={face} size={size} is={layers} /> : null}
            {(['eyes-open', 'eyes-half', 'eyes-closed', 'eyes-happy'] as const).filter(has).map((l) => <Patch key={l} layer={l} face={face} size={size} is={layers} />)}
            {has('brows-blank') && !banded ? <Patch layer="brows-blank" face={face} size={size} is={layers} /> : null}
            {has('brows-blank') && !banded ? (['brow-r', 'brow-l'] as const).filter(has).map((l) => <Part key={l} layer={l} face={face} size={size} now={now} />) : null}
            {(['mouth-o', 'mouth-smile'] as const).filter(has).map((l) => <Patch key={l} layer={l} face={face} size={size} is={layers} />)}
          </>
        ) : fixed && has(fixed) ? (
          <Image testID={`mascot-face-${fixed}`} source={face.layers[fixed]!.src} fadeDuration={0} style={box(face.layers[fixed]!.box, size)} />
        ) : null}
        {overBase.map((p, i) => (
          <Animated.Image key={i} testID={`mascot-gear-${i}`} source={p} fadeDuration={0} resizeMode="contain" onLoad={() => setBaseIn((all) => new Set(all).add(p))} style={[fill, gearUp]} />
        ))}
      </Animated.View>
      {alive && drawn && cut ? drawn.files.map((f, i) => {
        const over = placeFrames(cut, drawn.cuts[i])
        const at = { position: 'absolute' as const, left: over.left * size, top: over.top * size, width: over.side * size, height: over.side * size }
        const { name: of, i: n } = drawn.shots[i]
        if (drawn.same[i] !== i) return null
        return (
          <Fragment key={`${drawn.key}${i}`}>
            <Frame same={frameSame} index={i} source={f} up={up} onLoad={() => load(drawn.key, i)} style={at} />
            {(dress(MASCOT_GEAR.moves[of]?.[n], gear, MASCOT_GEAR.order) ?? []).map((p, j) => (
              <Frame key={j} id={`mascot-gear-frame-${i}-${j}`} same={frameSame} index={i} source={p} up={up} bare={bare} onLoad={() => load(drawn.key, p, true)} style={at} />
            ))}
          </Fragment>
        )
      }) : null}
    </Animated.View>
  )

  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>{picture}</View>
  )
}
