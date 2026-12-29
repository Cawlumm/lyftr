import { useMemo, useRef } from 'react'
import { makeMutable, useAnimatedReaction, useDerivedValue, withDelay, withRepeat, withSequence, withSpring, withTiming, Easing, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { haptic } from '../../lib/haptics'
import { EASING } from '../../theme/motion'
import { FADE_ALWAYS, LYFTR_BAR as M } from '../../theme/lyftrMotion'
import { PARTS, UNIT, type PartIndex } from '../ui/lyftrBar/shape'
import { useLyftrBar, type BarStart, type BarValues, type PartKind } from '../ui/lyftrBar/useLyftrBar'
import { flightMs, type BarPose, type BigHome, type Point } from './barPath'

/** One answer's flight, beside the part's own `p`. */
export interface FlightValues {
  from: SharedValue<Point>
  to: SharedValue<Point>
  /** Landing on the full-size bar. */
  big: SharedValue<boolean>
  /** The card object that is away; empty when none is. */
  id: SharedValue<string>
}

type Home = Point & { scale: number }

const out = EASING.enter
const outQuad = Easing.out(Easing.quad)
const inQuad = Easing.in(Easing.quad)
const inOut = Easing.inOut(Easing.quad)
// Not a default parameter: on a phone a worklet reads what it captured inside its body, so a default
// that names a captured value throws there, on the UI thread, where nothing catches it.
const ease = (duration: number, easing?: typeof out | typeof inQuad) => {
  'worklet'
  return { duration, easing: easing ?? out }
}

function partsOn(bar: BarValues): number {
  'worklet'
  let n = 0
  for (const s of bar.parts) if (s.kind.value === 2 || (s.kind.value === 1 && s.p.value >= 1)) n++
  return n
}

function settleBend(bar: BarValues, velocity: number, reduced: boolean) {
  'worklet'
  const to = M.bend.rest[partsOn(bar)]
  bar.bendRest.value = to
  bar.bend.value = reduced ? to : withSpring(to, { ...M.bend.spring, velocity })
}

function landed(bar: BarValues, side: -1 | 1, big: boolean) {
  'worklet'
  const f = big ? M.land.big : M.land.header
  bar.dip.value = withSequence(withTiming(f.dip, ease(M.land.dipIn)), withTiming(0, ease(M.land.dipOut, inOut)))
  if (side < 0) {
    bar.tilt.value = withSpring(-f.tilt, { ...f.into, velocity: -f.kick })
  } else {
    bar.tilt.value = withSpring(0, { ...f.level, velocity: f.kick })
    settleBend(bar, f.whip, false)
    scheduleOnRN(big ? haptic.commit : haptic.tap)
  }
}

function lifted(bar: BarValues) {
  'worklet'
  bar.dip.value = withSequence(withTiming(-M.unload.lift, ease(M.unload.upMs)), withTiming(0, ease(M.unload.backMs, inOut)))
  bar.tilt.value = withSpring(0, { ...M.land.header.level, velocity: M.unload.kick })
  settleBend(bar, M.unload.whip, false)
}

// A landing is read from the answer's own position, never from a clock, so one that was turned
// round in the air neither knocks the bar nor buzzes.
function useLanding(bar: BarValues, flight: FlightValues, part: PartIndex, reduced: boolean) {
  const { kind, p } = bar.parts[part]
  useAnimatedReaction(
    () => (kind.value !== 1 ? -1 : p.value >= 1 ? 2 : p.value >= M.flight.leftLands ? 1 : 0),
    (now, before) => {
      if (before === null || now === before || reduced || flight.id.value === '') return
      if (now === 2) landed(bar, 1, flight.big.value)
      else if (now === 1 && before < 1) landed(bar, -1, flight.big.value)
      else if (before === 2 && now >= 0) lifted(bar)
      else if (before === 1 && now === 0) bar.tilt.value = withSpring(0, M.land.header.level)
    },
  )
}

/**
 * Everything the barbell does during onboarding. Each move gives its values one new target from
 * wherever they are, so any move can cut into any other; nothing queues and nothing blocks a tap.
 */
export function useBarMoves(start: () => BarStart, reduced: boolean, isDark: boolean) {
  const bar = useLyftrBar(start)
  const flights = useRef<readonly FlightValues[] | null>(null)
  flights.current ??= PARTS.map(() => ({ from: makeMutable<Point>({ x: 0, y: 0 }), to: makeMutable<Point>({ x: 0, y: 0 }), big: makeMutable(false), id: makeMutable('') }))
  const [a, b, c, d] = flights.current
  useLanding(bar, a, 0, reduced)
  useLanding(bar, b, 1, reduced)
  useLanding(bar, c, 2, reduced)
  useLanding(bar, d, 3, reduced)

  const pose = useDerivedValue<BarPose>(() => ({
    x: bar.x.value,
    y: bar.y.value + bar.dip.value + bar.hop.value,
    scale: bar.scale.value,
    angle: ((bar.tilt.value + bar.rock.value) * Math.PI) / 180,
    ride: (bar.bend.value - bar.bendRest.value) * M.bend.ride,
  }))

  const moves = useMemo(() => {
    const list = [a, b, c, d]
    const fade = (ms: number) => ({ ...ease(ms, EASING.linear), reduceMotion: FADE_ALWAYS })
    const calm = () => {
      bar.rock.value = withTiming(0, ease(120))
    }

    // Whatever a failed build did to it is undone, in place.
    const mend = () => {
      if (bar.grey.value === 0) return
      bar.grey.value = withTiming(0, reduced ? fade(M.reducedMs) : ease(M.failed.backMs))
      if (reduced) return
      const rest = M.bend.rest[bar.parts.filter((p) => p.kind.value !== 0).length]
      bar.tilt.value = withSpring(0, M.failed.spring)
      bar.bendRest.value = rest
      bar.bend.value = withSpring(rest, M.failed.spring)
    }

    // Reduced motion: it fades out, is somewhere else, and fades in.
    const fadeTo = (home: Home, also?: () => void) => {
      const there = () => {
        'worklet'
        bar.x.value = home.x
        bar.y.value = home.y
        bar.scale.value = home.scale
        bar.tilt.value = 0
        bar.dip.value = 0
        bar.hop.value = 0
        also?.()
      }
      bar.opacity.value = withSequence(
        FADE_ALWAYS,
        withTiming(0, fade(80), (done) => {
          'worklet'
          if (done) there()
        }),
        withTiming(1, fade(120)),
      )
    }

    return {
      /** Put it somewhere with no move: the window changed size. */
      put(home: Home) {
        bar.x.value = home.x
        bar.y.value = home.y
        bar.scale.value = home.scale
      },

      outlines(on: boolean, delay = 0) {
        bar.outlines.value = withDelay(reduced ? 0 : delay, withTiming(on ? 1 : 0, reduced ? fade(120) : ease(160)))
      },

      /** The app mark's barbell leaves its tile, drops its plates and springs straight. */
      intro(from: Home, home: Home) {
        const I = M.intro
        bar.opacity.value = 1
        if (reduced) return
        bar.x.value = from.x
        bar.y.value = from.y
        bar.scale.value = from.scale
        bar.bend.value = 1
        bar.bendRest.value = 1
        bar.bendRest.value = withDelay(I.straightenAt, withTiming(0, { duration: 0 }))
        bar.shed.value = 0
        bar.shed.value = withDelay(I.shedDelay, withTiming(1, ease(I.shedMs, inQuad)))
        bar.bend.value = withDelay(I.straightenAt, withSpring(0, M.bend.spring))
        bar.x.value = withSpring(home.x, I.x)
        bar.y.value = withSpring(home.y, I.y)
        bar.scale.value = withSpring(home.scale, I.scale)
        bar.tilt.value = withSequence(withTiming(I.tilt, ease(I.tiltMs)), withSpring(0, M.land.header.level))
        bar.outlines.value = 0
        bar.outlines.value = withDelay(I.outlinesAt, withTiming(1, ease(I.outlinesMs)))
      },

      toHeader(home: Home) {
        calm()
        mend()
        if (reduced) return fadeTo(home)
        bar.x.value = withSpring(home.x, M.travel.x)
        bar.y.value = withSpring(home.y, M.travel.y)
        bar.scale.value = withSpring(home.scale, M.travel.scale)
      },

      /** Falls out of the header to full size, and rocks if it is kept waiting there. */
      toFull(home: BigHome, waits: boolean) {
        mend()
        bar.slate.value = 1
        const to = { x: home.x, y: home.y, scale: 1 }
        if (reduced) return fadeTo(to)
        bar.x.value = withSpring(to.x, M.travel.x)
        bar.y.value = withDelay(M.drop.delay, withSpring(to.y, M.drop.y))
        bar.scale.value = withDelay(M.drop.delay, withSpring(1, M.drop.scale))
        const quarter = M.rock.cycleMs / 4
        if (waits) {
          bar.rock.value = withDelay(
            M.rock.after,
            withRepeat(withSequence(withTiming(M.rock.deg, ease(quarter, outQuad)), withTiming(-M.rock.deg, ease(quarter * 2, inOut)), withTiming(0, ease(quarter, inQuad))), -1),
          )
        }
      },

      /** No plan came back. */
      fail(home: Home) {
        const X = M.failed
        calm()
        if (reduced) {
          fadeTo(home, () => {
            'worklet'
            bar.grey.value = 1
            bar.tilt.value = X.tilt
          })
          return
        }
        bar.grey.value = withTiming(1, ease(X.greyMs))
        bar.tilt.value = withSpring(X.tilt, X.spring)
        bar.bendRest.value = X.bend
        bar.bend.value = withSpring(X.bend, X.spring)
        bar.y.value = withSpring(home.y, M.travel.y)
      },

      /** The words above it turned out longer or shorter than expected. */
      nudgeFull(home: Point) {
        bar.y.value = reduced ? home.y : withSpring(home.y, M.drop.y)
      },

      /** The plan is in: it loads up, jumps, lands as the app icon and hops once more. */
      ready(home: BigHome) {
        const R = M.ready
        const icon = home.icon / 100 / UNIT
        calm()
        if (reduced) {
          fadeTo({ x: home.x, y: home.y, scale: icon }, () => {
            'worklet'
            bar.slate.value = 0
            bar.tileScale.value = 1
            bar.tile.value = 1
            bar.pale.value = 1
          })
          haptic.success()
          return
        }
        const lands = R.loadMs + R.upMs + R.downMs
        bar.dip.value = withSequence(withTiming(R.loadDip, ease(R.loadMs)), withTiming(0, ease(120)))
        bar.hop.value = withSequence(
          withDelay(R.loadMs, withTiming(-home.jump, ease(R.upMs))),
          withTiming(0, ease(R.downMs, inQuad), (done) => {
            'worklet'
            if (done) scheduleOnRN(haptic.commit)
          }),
          withDelay(R.pauseMs, withTiming(-R.hopPx, ease(R.hopUpMs))),
          withTiming(0, ease(R.hopDownMs, inQuad), (done) => {
            'worklet'
            if (done) scheduleOnRN(haptic.success)
          }),
        )
        // The whips after each landing are timed swings of the bend spring (see lyftrMotion.ts).
        bar.bend.value = withSequence(
          withTiming(R.loadBend, ease(R.loadMs, outQuad)),
          withTiming(R.airBend, ease(130)),
          withTiming(1.1, ease(R.upMs + R.downMs - 130, inOut)),
          withTiming(R.landBend, ease(75, outQuad)),
          withTiming(0.8, ease(170, inOut)),
          withTiming(1.05, ease(R.pauseMs + R.hopUpMs + R.hopDownMs - 245, inOut)),
          withTiming(R.hopBend, ease(70, outQuad)),
          withSpring(1, M.bend.spring),
        )
        bar.bendRest.value = 1
        bar.apart.value = withSequence(withDelay(R.loadMs + 60, withTiming(R.apart, ease(200))), withDelay(10, withTiming(0, ease(R.downMs - 20, inQuad))))
        bar.tilt.value = withSequence(withDelay(R.loadMs, withTiming(R.tilt[0], ease(190))), withTiming(R.tilt[1], ease(200, inOut)), withTiming(0, ease(R.upMs + R.downMs - 390 + 30, inOut)))
        bar.slate.value = withDelay(R.loadMs + 60, withTiming(0, ease(160)))
        bar.scale.value = withDelay(R.loadMs + 40, withTiming(icon, ease(R.upMs + R.downMs - 40, inOut)))
        bar.tile.value = withDelay(lands, withTiming(1, { duration: 0 }))
        bar.pale.value = withDelay(lands, withTiming(1, { duration: 0 }))
        bar.tileScale.value = R.tile.from
        bar.tileScale.value = withDelay(lands, withSpring(1, R.tile.spring))
        bar.spark.value = 0
        bar.spark.value = withDelay(lands, withTiming(1, ease(R.sparkMs)))
        const hop = R.pauseMs + R.hopUpMs + R.hopDownMs
        bar.squash.value = withSequence(
          withDelay(lands, withTiming(R.squash, ease(45))),
          withTiming(0, ease(120, inOut)),
          withDelay(hop - 165, withTiming(R.hopSquash, ease(45))),
          withTiming(0, ease(120, inOut)),
        )
      },

      /** Pushed up into the header while the tile turns into the card below it. */
      push(home: Home) {
        const P = M.press
        const onPage = isDark ? 1 : 0
        if (reduced) {
          fadeTo(home, () => {
            'worklet'
            bar.tile.value = 0
            bar.pale.value = onPage
          })
          return
        }
        bar.dip.value = withSequence(withTiming(P.dip, ease(P.dipMs)), withTiming(0, ease(180, inOut)))
        bar.bend.value = withSequence(withTiming(P.bend, ease(P.dipMs)), withSpring(1, M.bend.spring))
        bar.x.value = withSpring(home.x, M.travel.x)
        bar.y.value = withDelay(P.delay, withSpring(home.y, P.y))
        bar.scale.value = withDelay(P.delay, withSpring(home.scale, P.scale))
        bar.tile.value = withTiming(0, ease(P.tileMs, outQuad))
        // At once: halfway between the two colours every piece of the bar shows its edges.
        bar.pale.value = withDelay(P.tileMs / 2, withTiming(onPage, { duration: 0 }))
      },

      /** An answer sets off from its card. */
      send(part: PartIndex, id: string, from: Point, to: Point, big: boolean) {
        const s = bar.parts[part]
        const f = list[part]
        if (f.id.value !== id || s.kind.value !== 1) s.p.value = 0
        f.from.value = from
        f.to.value = to
        f.big.value = big
        f.id.value = id
        s.kind.value = 1
        s.opacity.value = 1
        s.p.value = withTiming(1, { duration: flightMs(from, to) * (1 - s.p.value), easing: Easing.linear })
      },

      /** A part with nothing to fly: a skipped question, or reduced motion. */
      add(part: PartIndex, kind: PartKind) {
        const s = bar.parts[part]
        list[part].id.value = ''
        s.opacity.value = 0
        s.p.value = 1
        s.kind.value = kind
        s.opacity.value = withTiming(1, reduced ? fade(M.reducedMs) : ease(M.skipMs))
        const rest = M.bend.rest[bar.parts.filter((x, i) => i === part || x.kind.value !== 0).length]
        bar.bendRest.value = rest
        bar.bend.value = reduced ? rest : withTiming(rest, ease(M.skipMs))
      },

      /** Back: the same way, the other way round, to a card at `from`. Null fades it off. */
      takeBack(part: PartIndex, id: string, from: Point | null, to: Point) {
        const s = bar.parts[part]
        const f = list[part]
        const gone = () => {
          'worklet'
          s.kind.value = 0
          s.p.value = 0
          f.id.value = ''
        }
        if (reduced || !from || s.kind.value !== 1) {
          f.id.value = ''
          s.opacity.value = withTiming(0, fade(120), (done) => {
            'worklet'
            if (!done) return
            gone()
            settleBend(bar, 0, reduced)
          })
          return
        }
        f.from.value = from
        f.to.value = to
        f.big.value = false
        f.id.value = id
        s.p.value = withTiming(0, { duration: Math.max(M.flight.backMinMs, M.flight.backMs * s.p.value), easing: inOut }, (done) => {
          'worklet'
          if (done) gone()
        })
      },

      /** Another card was picked while the last one's object was still coming home. */
      dropReturning(part: PartIndex) {
        const s = bar.parts[part]
        if (s.kind.value !== 1) return
        s.p.value = 0
        s.kind.value = 0
        list[part].id.value = ''
      },
    }
  }, [a, b, c, d, bar, reduced, isDark])

  return { bar, flights: flights.current, pose, moves }
}
