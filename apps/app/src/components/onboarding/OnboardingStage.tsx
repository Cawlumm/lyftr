import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { STEP_MOTION } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { useMotion } from '../../lib/useMotion'
import { HIDDEN } from '../ui/hidden'
import { Sky } from '../ui/Sky'
import { LyftrBar } from '../ui/lyftrBar/LyftrBar'
import { BAR_LENGTH, PARTS, UNIT, type PartIndex } from '../ui/lyftrBar/shape'
import type { PartKind } from '../ui/lyftrBar/useLyftrBar'
import type { ObjectKey } from '../ui/objects'
import { AnswerFlight } from './AnswerFlight'
import { BarLight } from './BarLight'
import { bigHome, failedHome, HALF_BAR, headerHome, isCompact, type Point, type StageSize } from './barPath'
import { BODY_BOTTOM, BODY_GAP, BODY_TOP, FOOTER } from './bodyLayout'
import { rectIn, StageContext, WORDS_GUESS, type FlightOrigin, type Stage, type ViewNode } from './stage'
import { StepLayers } from './StepLayers'
import { useBarMoves } from './useBarMoves'
import { STEPS, type StepKey } from './useOnboardingFlow'

/** What a question left on the bar: a real part, a stand-in for a skipped one, or nothing yet. */
export type Part = 'answer' | 'skip' | null

const KIND: Record<string, PartKind> = { answer: 1, skip: 2 }
const CAPTION_GAP = 20
// From the bar of a failed build to the answers under it, and what those and the three buttons below take.
const PILLS_GAP = 44
const PILLS_H = 36
const FAILED_FOOTER = 212
// The barbell of the app mark on the sign-up screen: its centre, and its length inside the 48px tile.
const MARK = { x: 44, y: 56, width: 33 }

// The bar and its light are drawn in boxes wider than a small phone, which must not make the page scroll.
const OVERLAY = [StyleSheet.absoluteFill, { overflow: 'hidden' as const }]

// The stage is redrawn for every step and answer, and these (hundreds of views) mostly have nothing
// new to draw while something is in the air.
const StageSky = memo(Sky)
const StageLight = memo(BarLight)
const StageBar = memo(LyftrBar)
const StageFlight = memo(AnswerFlight)

interface Props {
  step: StepKey
  listOpen: boolean
  parts: readonly [Part, Part, Part, Part]
  /** The card each answer stands on, for the object to leave from and return to. */
  origins: readonly (string | null)[]
  /** The flow has just begun: the bar makes its entrance. */
  fresh: boolean
  children: ReactElement
}

const asks = (step: StepKey) => step !== 'building' && step !== 'plan'

/**
 * The one place onboarding's steps are staged: it keeps the step on screen (and the one leaving)
 * and, over them, the barbell that is the progress. What the bar carries follows from `parts`
 * alone, so however fast someone goes forward and back it ends up holding their answers.
 */
export function OnboardingStage({ step, listOpen, parts, origins, fresh, children }: Props) {
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  const size = useMemo<StageSize>(
    () => ({ width: box?.width ?? window.width, height: box?.height ?? window.height, top: insets.top, bottom: insets.bottom }),
    [box, window.width, window.height, insets.top, insets.bottom],
  )
  const header = useMemo(() => headerHome(size), [size])
  const [words, setWords] = useState(WORDS_GUESS)
  const wordsEnd = size.top + header.band + BODY_TOP + words
  const full = useMemo(() => bigHome(size, wordsEnd), [size, wordsEnd])

  const [failed, setFailed] = useState(false)
  const onFull = step === 'building'
  const lost = useMemo(() => failedHome(size, wordsEnd), [size, wordsEnd])

  // Where the sign-up screen's mark was: the bar leaves from there, so something carries across.
  const entrance = fresh && !reduced ? { x: (size.width - Math.min(size.width, 576)) / 2 + MARK.x, y: size.top + MARK.y, scale: MARK.width / BAR_LENGTH / UNIT } : null
  const { bar, flights, pose, moves } = useBarMoves(
    () => ({
      ...(onFull ? { x: full.x, y: full.y, scale: 1 } : header),
      ...(entrance ? { ...entrance, loaded: true } : null),
      outlines: asks(step) && !entrance ? 1 : 0,
      kinds: parts.map((p) => (p ? KIND[p] : 0)) as PartKind[],
      pale: isDark,
    }),
    reduced,
    isDark,
  )

  const root = useRef<ViewNode>(null)
  const registry = useRef(new Map<string, FlightOrigin>()).current
  const [objects, setObjects] = useState<({ key: ObjectKey; size: number } | null)[]>([null, null, null, null])
  const fromIcon = useRef<{ top: number; width: number } | null>(null)

  // Where a card's object rests, in stage coordinates: a block still arriving is measured where it
  // is going. Null when the card is not on screen.
  const restOf = useCallback(
    (id: string | null): { at: Point; origin: FlightOrigin } | null => {
      const origin = id === null ? undefined : registry.get(id)
      if (!origin) return null
      const r = rectIn(root, origin.node)
      if (!r) return null
      const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 - (origin.arriving?.value ?? 0) }
      return at.y < 0 || at.y > size.height - size.bottom - 60 ? null : { at, origin }
    },
    [registry, size],
  )

  // Follow the steps. Runs after the new step has mounted, so both cards can be measured.
  const seen = useRef<{ step: StepKey; onFull: boolean; failed: boolean; parts: readonly Part[] } | null>(null)
  const [sent, setSent] = useState<{ part: PartIndex; id: string; from: Point; to: Point; big: boolean }[]>([])
  const key = parts.join()
  useLayoutEffect(() => {
    const before = seen.current
    seen.current = { step, onFull, failed, parts }
    // Only the arrival out of Building opens the card out of the icon.
    if (before?.step === 'plan') fromIcon.current = null
    if (!before) {
      if (entrance) moves.intro(entrance, header)
      return
    }
    const to: Point = onFull ? full : header
    const going: typeof sent = []
    for (const i of PARTS) {
      if (parts[i] === before.parts[i]) continue
      if (parts[i] === 'answer') {
        const rest = reduced ? null : restOf(origins[i])
        if (!rest) moves.add(i, 1)
        else {
          setObjects((o) => o.map((x, n) => (n === i ? { key: rest.origin.objectKey, size: rest.origin.size } : x)))
          going.push({ part: i, id: origins[i]!, from: rest.at, to, big: onFull })
        }
      } else if (parts[i] === 'skip') moves.add(i, 2)
      else moves.takeBack(i, origins[i] ?? '', reduced ? null : restOf(origins[i])?.at ?? null, header)
    }
    if (going.length > 0) setSent(going)
    if (step !== before.step || failed !== before.failed) {
      if (step === 'plan') {
        if (before.onFull) moves.push(header)
      } else if (onFull && failed) moves.fail(lost)
      else if (onFull) moves.toFull(full, true)
      else if (before.onFull) moves.toHeader(header)
      moves.outlines(asks(step))
    }
    // The rest is read as it is now; only a change of step or answer moves the bar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, failed, key])

  // An answer sets off once its picture is on the overlay, so it never blinks between the two.
  useLayoutEffect(() => {
    // Fast Refresh runs this again, by when the answer may have been taken back.
    for (const s of sent) if (parts[s.part] === 'answer') moves.send(s.part, s.id, s.from, s.to, s.big)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent])

  // Another card picked while the last one's object is still on its way back.
  const picked = origins.join()
  useEffect(() => {
    for (const i of PARTS) if (parts[i] === null && flights[i].id.value !== '' && flights[i].id.value !== origins[i]) moves.dropReturning(i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked])

  // A new window size, or words of another length than expected.
  const home = failed ? lost : full
  const placed = useRef({ header, home })
  useEffect(() => {
    const was = placed.current
    placed.current = { header, home }
    if (onFull) {
      if (was.home.x !== home.x) moves.put({ x: home.x, y: home.y, scale: 1 })
      else if (Math.abs(was.home.y - home.y) > 1) moves.nudgeFull(home)
    } else if (was.header.x !== header.x || was.header.y !== header.y || was.header.scale !== header.scale) moves.put(header)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [header, home])

  const latest = useRef(full)
  latest.current = full
  const captionTop = full.y + Math.max(full.icon / 2, HALF_BAR) + CAPTION_GAP
  const pillsTop = lost.y + HALF_BAR + PILLS_GAP
  const stage = useMemo<Stage>(
    () => ({
      headerBand: header.band,
      compact: isCompact(size),
      room: size.height - size.top - size.bottom - header.band - BODY_TOP - BODY_GAP - BODY_BOTTOM - FOOTER,
      origins: registry,
      parts: bar.parts,
      flights,
      root,
      building: {
        captionGap: Math.max(0, (failed ? pillsTop : captionTop) - wordsEnd - BODY_GAP),
        pills: pillsTop + PILLS_H <= size.height - size.bottom - FAILED_FOOTER,
        words: setWords,
        failed: setFailed,
        ready: () => {
          const f = latest.current
          fromIcon.current = { top: f.y - f.icon / 2, width: f.icon }
          moves.ready(f)
        },
      },
      card: () => fromIcon.current,
    }),
    [header.band, size, registry, bar, flights, captionTop, pillsTop, failed, wordsEnd, moves],
  )

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    if (width > 0) setBox((b) => (b && b.width === width && b.height === height ? b : { width, height }))
  }
  const quiet = useQuiet(step, key)

  return (
    <StageContext.Provider value={stage}>
      <View ref={root} collapsable={false} className="flex-1 bg-surface-base" onLayout={onLayout}>
        <StageSky />
        <View style={OVERLAY} pointerEvents="none" {...HIDDEN}><StageLight bar={bar} headerScale={header.scale} /></View>
        <StepLayers
          step={{ id: listOpen ? 'list' : step, order: STEPS.indexOf(step) * 2 + (listOpen ? 1 : 0), chrome: step !== 'building' || failed, anew: step === 'building' }}
          quiet={quiet}
          arrives={fresh}
          delay={step === 'building' ? STEP_MOTION.buildingDelay : 0}
        >
          {children}
        </StepLayers>
        <View style={OVERLAY} pointerEvents="none" {...HIDDEN}>
          <StageBar bar={bar} outlineScale={header.scale} />
          {PARTS.map((i) => (
            <StageFlight key={i} part={i} values={bar.parts[i]} flight={flights[i]} pose={pose} width={size.width} object={objects[i]} />
          ))}
        </View>
      </View>
    </StageContext.Provider>
  )
}

// Whether the last move put a skipped question's stand-in on, or took one off: then the steps
// change quietly too, because nothing was answered.
function useQuiet(step: StepKey, parts: string): boolean {
  const last = useRef({ step, parts, quiet: false })
  if (last.current.step !== step) {
    const a = last.current.parts.split(',')
    const b = parts.split(',')
    last.current = { step, parts, quiet: b.some((p, i) => p !== a[i] && (p === 'skip' || a[i] === 'skip')) }
  }
  return last.current.quiet
}
