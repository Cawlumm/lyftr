import { useEffect, useRef, useState } from 'react'
import { Image, Platform, Pressable, Text, View, useWindowDimensions, type ViewStyle } from 'react-native'
import Svg, { Ellipse } from 'react-native-svg'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, type AnimatedStyle } from 'react-native-reanimated'
import { groupOf, removableSet, setOrdinals, useTranslation, type ActiveSessionExercise } from '@lyftr/shared'
import { setOrdinalLabel } from '../SetOptionsSheet'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { Minus, Plus } from '../../ui/icons'
import { SoftEllipse } from '../../ui/SoftEllipse'
import { Rod } from '../../ui/objects/steel'
import { MEMBER, PLATE, STEEL } from '../../ui/objects/hues'
import { useMotion } from '../../../lib/useMotion'
import { useTheme } from '../../../theme/useTheme'
import { GYM_MOMENT, GYM_SET as M } from '../../../theme/lyftrMotion'
import { SET } from './art'
import { barSteps, memberTag, plateColour, type Step } from './model'

/** The set just logged: `n` counts them, `key` is its place, `quick` is two in one breath. */
export interface Landing { n: number; key: string; quick: boolean; flight?: 'first' | 'last'; at: number }
// A plate that mounts later than this after its logging is simply on the bar.
const FRESH_MS = 1000
export const stepKey = (s: Step) => `${s.exIdx}:${s.setIdx}`

const web = Platform.OS === 'web'
// Up to this many plates stand apart; more are pushed together, as on a real bar.
const APART = 6
const TARGET = 44
// Plates of a finished exercise stand this far apart, share of a full-size one.
export const PACKED = 13.4 / 44
// Where the bar begins, in line with the words; where the first plate stands, past the stop; and the
// room the bar's end and "+" take after the last.
export const START = 20
const LEAD = 36
const END_ROOM = 58
// With the minus before the "+": two targets side by side.
const PAIR_ROOM = END_ROOM + TARGET
const MOST_PITCH = 60

// The bar and what stands on it, at a set's picture of 44 x 70, smaller on a short phone. `hole` is the
// plate's hole from the picture's left, where the bar comes out.
export const sizes = (small: boolean) => {
  const w = small ? 32 : 44
  const h = small ? 51 : 70
  const k = w / 44
  const thick = small ? 7 : 9
  // The middle of the bar.
  const mid = h / 2 + 0.5
  return { w, h, k, thick, mid, top: mid - thick / 2, hole: 28 * k, height: small ? 58 : 78 }
}

// A plate threaded on the bar: the bar runs behind its left side, comes out of its hole and goes on
// over its face, so no hole shows. `arrive`: it has just been logged and drops onto the bar, or for a
// moment worth marking flies to it from the big plate. It is already there for everything but the eye.
export function Threaded({ source, small, arrive, falling }: { source: number; small: boolean; arrive?: 'drop' | 'fly'; /** Where it is, when something else moves it. */ falling?: AnimatedStyle<ViewStyle> }) {
  const { reduced } = useMotion()
  const fall = useSharedValue(0)
  useEffect(() => {
    if (!arrive || reduced) return
    fall.value = 1
    fall.value = withTiming(0, { duration: arrive === 'fly' ? M.flightMs : M.dropMs })
    // Only as it mounts or lands: a later logging is another plate's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrive])
  const fly = arrive === 'fly'
  const style = useAnimatedStyle(() => (fly
    ? { transform: [{ translateY: M.flightPx * fall.value }, { scale: 1 + M.flightGrow * fall.value }] }
    : { transform: [{ translateY: -M.dropPx * fall.value }], opacity: 1 - 0.6 * fall.value }))
  const { w, h, k, thick, top, hole } = sizes(small)
  const from = hole - 2.5 * k
  return (
    <>
      <SoftEllipse width={24 * k} height={7 * k} color="#05142D" opacity={0.4} style={{ left: 25 * k, top: top + thick }} />
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: w, height: h }, falling ?? style]}>
        <Image source={source} style={{ width: w, height: h }} />
      </Animated.View>
      <Rod testID="gym-set-through" style={{ left: from, width: w + 2 - from, top, height: thick, borderTopLeftRadius: thick / 2, borderBottomLeftRadius: thick / 2, boxShadow: '-1.5px 1.5px 2px -1px rgba(5,20,45,0.55)' }} />
    </>
  )
}

// A set still to do: a small ring on the bar.
function Pip({ small, room, colour }: { small: boolean; room: number; /** In a superset: whose set it is. */ colour?: string }) {
  const { isDark } = useTheme()
  const steel = STEEL[isDark ? 'dark' : 'light']
  const { k, mid, w } = sizes(small)
  const d = Math.max(8, Math.min(15 * Math.max(0.8, k), room - 2))
  return <View testID="gym-set-planned" style={{ position: 'absolute', left: (w - d) / 2 - k / 2, top: mid - d / 2, width: d, height: d, borderRadius: d / 2, borderWidth: d / 5, borderColor: colour ?? steel.body, backgroundColor: steel.pip }} />
}

// Around the one set the big plate is about: empty until it is done.
function Oval({ small, clear }: { small: boolean; clear: boolean }) {
  const { isDark } = useTheme()
  const theme = isDark ? 'dark' : 'light'
  const { k, h } = sizes(small)
  const width = 37 * k
  const height = h + 1
  return (
    <View testID="gym-set-ring" pointerEvents="none" style={{ position: 'absolute', top: 0, left: 3 * k, width, height }}>
      <Svg width={width} height={height}>
        <Ellipse cx={width / 2} cy={height / 2} rx={(width - 2.25) / 2} ry={(height - 2.25) / 2} stroke={PLATE[theme].on} strokeWidth={2.25} fill={clear ? 'none' : STEEL[theme].spot} />
      </Svg>
    </View>
  )
}

// The stop at the bar's left end and the cap at its right.
export function Stop({ small }: { small: boolean }) {
  const { k, mid } = sizes(small)
  return <Rod stops={[0, 0.14, 0.34, 0.6, 1]} style={{ left: START, top: mid - 15.5 * k, width: 11 * k, height: 31 * k, borderRadius: 5 * k }} />
}
export function Cap({ small, left }: { small: boolean; left: number }) {
  const { k, mid } = sizes(small)
  return <Rod style={{ left, top: mid - 6 * k, width: 7 * k, height: 12 * k, borderRadius: 3.5 * k }} />
}

// A plate of a finished exercise slides up to its neighbour: the bar closes up.
function Closing({ from, to, small, still, delay, children }: { from: number; to: number; small: boolean; still: boolean; delay: number; children: React.ReactNode }) {
  const { w, h } = sizes(small)
  const off = useSharedValue(still ? 0 : from - to)
  useEffect(() => {
    if (still) return
    off.value = withDelay(delay, withSequence(withTiming(-GYM_MOMENT.done.knockPx, { duration: GYM_MOMENT.done.closeMs }), withSpring(0, GYM_MOMENT.done.knock)))
    // Once, as the exercise is done.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: off.value }] }))
  return <Animated.View style={[{ position: 'absolute', top: 0, left: to, width: w, height: h }, style]}>{children}</Animated.View>
}

/** A finished exercise in place of its plates, with what it came to. */
export interface Closed {
  title: string
  value: string
  /** Against last time. */
  than: string
  /** How long it waits: the moment of a best comes first. */
  delay: number
  still: boolean
  onOpen: () => void
}

interface Props {
  rows: ActiveSessionExercise[]
  exIdx: number
  /** The set on the plate; absent when the exercise is done. */
  current: Step | null
  editing: boolean
  restingKey: string | null
  landing: Landing | null
  small: boolean
  onSelect: (step: Step) => void
  /** The "+" at the bar's end. */
  onAdd: () => void
  /** The minus beside it, for the last set still to do. */
  onRemove: (setIdx: number) => void
  /** The sets that are a new best, as "exIdx:setIdx": their plates stay cream. */
  bests: Set<string>
  closed?: Closed
}

export function SetBar({ rows, exIdx, current, editing, restingKey, landing, small, onSelect, onAdd, onRemove, bests, closed }: Props) {
  const { t } = useTranslation()
  const { isDark, accent } = useTheme()
  const { reduced } = useMotion()
  const ink = PLATE[isDark ? 'dark' : 'light']
  // Never wider than the window: on the web a bar that was first the closed one is not measured.
  const { width: page } = useWindowDimensions()
  const [measured, setWidth] = useState(360)
  const width = Math.min(measured, page)
  const steps = barSteps(rows, exIdx)
  const at = current ? steps.findIndex((s) => stepKey(s) === stepKey(current)) : -1
  const size = sizes(small)
  const { w, k, thick, top, height } = size
  const round = (id: string, label: string, Icon: typeof Plus, onPress: () => void, style: object) => (
    <Pressable
      testID={id}
      onPress={onPress}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={label}
      className={`h-[44px] w-[44px] items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-70')}`}
      style={style}
    >
      <Icon size={20} color={ink.quiet} strokeWidth={2.2} />
    </Pressable>
  )
  const add = (style: object) => round('gym-add-set', t('workouts.active.addSet'), Plus, onAdd, style)
  const sets = rows[exIdx]?.sets ?? []
  const spare = removableSet(sets)
  // Room for the pair is kept while there is more than one set, so the plates stay where they are.
  const endRoom = sets.length > 1 ? PAIR_ROOM : END_ROOM

  const dip = useSharedValue(0)
  const seen = useRef(landing?.n)
  useEffect(() => {
    if (!landing || landing.n === seen.current) return
    seen.current = landing.n
    if (landing.quick || reduced) return
    const depth = landing.flight === 'last' ? M.lastDip : M.barDip
    dip.value = withDelay(landing.flight ? M.flightMs : M.dropMs, withSequence(withTiming(depth, { duration: M.dipInMs }), withSpring(0, M.barSpring)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing?.n])
  const dipped = useAnimatedStyle(() => ({ transform: [{ translateY: dip.value }] }))

  const set = (s: Step) => rows[s.exIdx].sets[s.setIdx]
  const source = (s: Step) => SET[bests.has(stepKey(s)) ? 'cream' : plateColour(rows, s.exIdx, set(s).is_warmup)]
  const member = (s: Step) => {
    const colour = groupOf(rows, s.exIdx) && plateColour(rows, s.exIdx, false)
    return colour === 'blue' || colour === 'bright' ? MEMBER[isDark ? 'dark' : 'light'][colour] : undefined
  }
  const spoken = (s: Step) => {
    const name = setOrdinalLabel(t, setOrdinals(rows[s.exIdx].sets)[s.setIdx])
    const key = set(s).completed
      ? (restingKey === stepKey(s) ? 'gym.set.chipDoneResting' : 'gym.set.chipDone')
      : (restingKey === stepKey(s) ? 'gym.set.chipResting' : 'gym.set.chip')
    const label = t(key, { set: name })
    return s.exIdx === exIdx ? label : `${rows[s.exIdx].exercise.name}, ${label}`
  }
  const arrival = (s: Step) => (landing?.key === stepKey(s) && !landing.quick && Date.now() - landing.at < FRESH_MS ? (landing.flight ? 'fly' : 'drop') : undefined)

  // What stands at a set's place: its plate once done, a ring before; the current one has the oval.
  const picture = (s: Step, left: number, room: number) => {
    const on = at >= 0 && stepKey(s) === stepKey(steps[at])
    return (
      <View key={stepKey(s)} pointerEvents="none" style={{ position: 'absolute', top: 0, left, width: w, height }}>
        {set(s).completed ? <Threaded source={source(s)} small={small} arrive={arrival(s)} /> : on ? null : <Pip small={small} room={room} colour={member(s)} />}
        {on && (editing || !set(s).completed) ? <Oval small={small} clear={set(s).completed} /> : null}
      </View>
    )
  }

  if (closed) {
    const gap = Math.min(w * PACKED, (width * 0.4 - w) / Math.max(1, steps.length - 1))
    const apartPitch = Math.min(MOST_PITCH, (width - LEAD - END_ROOM) / Math.max(1, steps.length))
    const first = START + 12 * k
    const end = first + (steps.length - 1) * gap + w + 8 * k
    return (
      // Keyed apart from the open bar, so that one is measured when it takes this one's place.
      <View key="closed" testID="gym-set-bar" className="flex-row items-center" style={{ minHeight: height, marginHorizontal: -20, marginTop: 8, paddingRight: 8 }}>
        <Pressable
          testID="gym-bar-closed"
          onPress={closed.onOpen}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={[closed.title, closed.value, closed.than, t('gym.done.open')].filter(Boolean).join(', ')}
          className="min-w-0 flex-1 flex-row items-center active:opacity-70"
          style={{ minHeight: height }}
        >
          <View style={{ width: end + 12 * k, height }}>
            <Rod style={{ left: START, width: end - START, top, height: thick }} />
            <Stop small={small} />
            {steps.map((s, i) => (
              <Closing key={stepKey(s)} from={LEAD + i * apartPitch} to={first + i * gap} small={small} still={closed.still} delay={closed.delay}>
                {set(s).completed ? <Threaded source={source(s)} small={small} /> : <Pip small={small} room={gap} colour={member(s)} />}
              </Closing>
            ))}
            <Cap small={small} left={end - 4 * k} />
          </View>
          <View className="min-w-0 flex-1 pr-1">
            <Text numberOfLines={2} maxFontSizeMultiplier={1.4} className="font-display text-base text-tx-primary">{closed.title}</Text>
            <Text numberOfLines={2} maxFontSizeMultiplier={1.4} className="font-sans text-sm" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>
              {closed.than ? `${closed.value}, ` : closed.value}
              {closed.than ? <Text className="font-sans-bold" style={{ color: accent }}>{closed.than}</Text> : null}
            </Text>
          </View>
        </Pressable>
        {add({})}
      </View>
    )
  }

  const room = width - LEAD - endRoom
  const n = Math.max(1, steps.length)
  const apart = steps.length <= APART && room / n >= TARGET
  const pictures: React.ReactNode[] = []
  const targets: React.ReactNode[] = []
  let end = LEAD

  const slot = (s: Step, left: number, wide: number) => {
    const on = at >= 0 && stepKey(s) === stepKey(steps[at])
    targets.push(
      <Pressable
        key={stepKey(s)}
        testID={`gym-plate-slot-${s.exIdx}-${s.setIdx}`}
        onPress={() => onSelect(s)}
        accessibilityRole={WEB_BUTTON}
        accessibilityLabel={spoken(s)}
        accessibilityState={{ selected: on }}
        {...(web ? { 'aria-pressed': on } : {})}
        style={{ position: 'absolute', top: 0, left, width: wide, height }}
      />,
    )
  }

  if (apart) {
    const pitch = Math.min(MOST_PITCH, room / n)
    for (const s of steps) {
      pictures.push(picture(s, end, pitch))
      slot(s, end + w / 2 - pitch / 2, pitch)
      end += pitch
    }
  } else {
    const done = steps.filter((s, i) => i !== at && set(s).completed)
    const todo = steps.filter((s, i) => i !== at && !set(s).completed)
    const now = at >= 0 ? TARGET : 0
    // All one gap, the current one with room of its own; a short run still to do keeps a finger's width.
    let gap = Math.min(MOST_PITCH, (room - now) / Math.max(1, done.length + todo.length))
    let ahead = gap
    if (todo.length && todo.length * gap < TARGET) {
      gap = Math.min(MOST_PITCH, (room - now - TARGET) / Math.max(1, done.length))
      ahead = TARGET / todo.length
    }
    const pack = (list: Step[], name: string, to: Step, step: number, from: number) => {
      if (!list.length) return
      list.forEach((s, i) => pictures.push(picture(s, end + i * step, step)))
      const right = end + list.length * step
      targets.push(<Pressable key={name} onPress={() => onSelect(to)} accessibilityRole={WEB_BUTTON} accessibilityLabel={name} style={{ position: 'absolute', top: 0, left: from, width: right - from, height }} />)
      end = right
    }
    // Each press on the done ones goes one set further back.
    const before = editing && at >= 0 ? steps.slice(0, at).filter((s) => set(s).completed) : done
    pack(done, t('gym.plate.done', { count: done.length }), before[before.length - 1] ?? done[done.length - 1], gap, 0)
    if (at >= 0) {
      pictures.push(picture(steps[at], end, TARGET))
      slot(steps[at], end, TARGET)
      end += TARGET
    }
    pack(todo, t('gym.plate.toGo', { count: todo.length }), todo.find((s) => steps.indexOf(s) > at) ?? todo[0], ahead, end)
  }

  return (
    <View
      key="open"
      testID="gym-set-bar"
      role="group"
      accessibilityLabel={t('gym.labels.sets')}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height, marginHorizontal: -20, marginTop: 8 }}
    >
      <Animated.View pointerEvents="box-none" style={[{ height }, dipped]}>
        <Rod style={{ left: START, width: end - START, top, height: thick }} />
        <Stop small={small} />
        {pictures}
        <Cap small={small} left={end - 4 * k} />
        {targets}
        {/* The number of sets, by one less or one more. */}
        <View className="flex-row" style={{ position: 'absolute', left: Math.min(end + 6, width - TARGET * (spare >= 0 ? 2 : 1) - 4), top: size.mid - TARGET / 2 }}>
          <View pointerEvents="none" style={{ position: 'absolute', left: 2, right: 2, top: 5, bottom: 5, borderRadius: 17, backgroundColor: STEEL[isDark ? 'dark' : 'light'].spot }} />
          {spare >= 0 ? round('gym-remove-set', t('gym.set.removeLast', { set: setOrdinalLabel(t, setOrdinals(sets)[spare]) }), Minus, () => onRemove(spare), {}) : null}
          {add({})}
          <Text aria-hidden accessible={false} pointerEvents="none" maxFontSizeMultiplier={1.2} className="absolute -left-2 -right-2 text-center font-sans-semibold text-[12px] leading-[14px]" style={{ top: 41, color: ink.quiet }}>{t('gym.labels.sets')}</Text>
        </View>
      </Animated.View>
    </View>
  )
}
