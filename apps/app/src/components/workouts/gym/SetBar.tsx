import { useEffect, useState } from 'react'
import { Image, Platform, Pressable, Text, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { setOrdinals, useTranslation, type ActiveSessionExercise } from '@lyftr/shared'
import { setOrdinalLabel } from '../SetOptionsSheet'
import { WEB_BUTTON } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useMotion } from '../../../lib/useMotion'
import { useTheme } from '../../../theme/useTheme'
import { GYM_SET as M } from '../../../theme/lyftrMotion'
import { SET } from './art'
import { barSteps, memberTag, plateColour, type Step } from './model'

/** The set just logged: `n` counts them, `key` is its place, `quick` is two in one breath. */
export interface Landing { n: number; key: string; quick: boolean; flight?: 'first' | 'last' }
export const stepKey = (s: Step) => `${s.exIdx}:${s.setIdx}`

const web = Platform.OS === 'web'
// Up to this many plates stand apart; more are pushed together, as on a real bar.
const APART = 6
const TARGET = 44
// A set's picture: 44 x 70, smaller on a short phone.
const plate = (small: boolean) => (small ? { w: 32, h: 51 } : { w: 44, h: 70 })
// Plates pushed together stand this far apart, share of a full-size one.
const PACKED = 13.4 / 44

// A plate that has just been logged drops onto the bar, or for a moment worth marking flies to it from
// the big plate. It is already there for everything but the eye.
function Edge({ source, arrive, small, left }: { source: number; arrive?: 'drop' | 'fly'; small: boolean; left?: number }) {
  const { reduced } = useMotion()
  const fall = useSharedValue(0)
  useEffect(() => {
    if (!arrive || reduced) return
    fall.value = 1
    fall.value = withTiming(0, { duration: arrive === 'fly' ? M.flightMs : M.dropMs })
    // Only as it mounts: a later logging is another plate's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const fly = arrive === 'fly'
  const style = useAnimatedStyle(() => (fly
    ? { transform: [{ translateY: M.flightPx * fall.value }, { scale: 1 + M.flightGrow * fall.value }] }
    : { transform: [{ translateY: -M.dropPx * fall.value }], opacity: 1 - 0.6 * fall.value }))
  const { w, h } = plate(small)
  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left: left ?? '50%', marginLeft: -w / 2, width: w, height: h }, style]}>
      <Image source={source} style={{ width: w, height: h }} />
    </Animated.View>
  )
}

// A set still to do: the same plate, pale by day and without light by night.
function Planned({ small, left }: { small: boolean; left?: number }) {
  const { isDark } = useTheme()
  const { w, h } = plate(small)
  return <Image testID="gym-set-planned" source={SET[isDark ? 'night' : 'pale']} style={{ position: 'absolute', top: 0, left: left ?? '50%', marginLeft: -w / 2, width: w, height: h }} />
}

// Around the one set the big plate is about.
function Ring({ width, small }: { width: number; small: boolean }) {
  const { isDark } = useTheme()
  const h = plate(small).h
  return <View testID="gym-set-ring" style={{ position: 'absolute', top: -2, height: h + 4, left: width / 2 - 18, width: 36, borderRadius: 15, borderWidth: 2.5, borderColor: PLATE[isDark ? 'dark' : 'light'].on }} />
}

// Set on the group, not on each plate, or they would show through each other.
const PLANNED_OPACITY = { light: 0.9, dark: 1 }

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
}

export function SetBar({ rows, exIdx, current, editing, restingKey, landing, small, onSelect }: Props) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const [width, setWidth] = useState(360)
  const steps = barSteps(rows, exIdx)
  const at = current ? steps.findIndex((s) => stepKey(s) === stepKey(current)) : -1

  const dip = useSharedValue(0)
  useEffect(() => {
    if (!landing || landing.quick || reduced) return
    const depth = landing.flight === 'last' ? M.lastDip : M.barDip
    dip.value = withDelay(landing.flight ? M.flightMs : M.dropMs, withSequence(withTiming(depth, { duration: M.dipInMs }), withSpring(0, M.barSpring)))
    // Only a new logging moves it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing?.n])
  const rod = useAnimatedStyle(() => ({ transform: [{ translateY: dip.value }] }))

  const set = (s: Step) => rows[s.exIdx].sets[s.setIdx]
  const source = (s: Step) => SET[plateColour(rows, s.exIdx, set(s).is_warmup)]
  const planned = PLANNED_OPACITY[isDark ? 'dark' : 'light']
  const shortName = (s: Step) => {
    const o = setOrdinals(rows[s.exIdx].sets)[s.setIdx]
    return o.warmup ? t('workouts.set.warmupShort') : `${memberTag(rows, s.exIdx) ?? ''}${o.ordinal}`
  }
  const spoken = (s: Step) => {
    const name = setOrdinalLabel(t, setOrdinals(rows[s.exIdx].sets)[s.setIdx])
    const key = set(s).completed
      ? (restingKey === stepKey(s) ? 'gym.set.chipDoneResting' : 'gym.set.chipDone')
      : (restingKey === stepKey(s) ? 'gym.set.chipResting' : 'gym.set.chip')
    const label = t(key, { set: name })
    return s.exIdx === exIdx ? label : `${rows[s.exIdx].exercise.name}, ${label}`
  }
  const height = small ? 74 : 92
  const labelStyle = (on: boolean) => ({ fontSize: on ? (small ? 18 : 21) : small ? 14 : 15, color: on ? ink.text : ink.quiet, fontVariant: ['tabular-nums' as const] })
  const label = (text: string, on: boolean) => (
    <Text numberOfLines={1} maxFontSizeMultiplier={1.4} className={`absolute bottom-0 left-0 right-0 text-center ${on ? 'font-sans-bold' : 'font-sans-semibold'}`} style={labelStyle(on)}>{text}</Text>
  )

  const arrival = (s: Step) => (landing?.key === stepKey(s) && !landing.quick ? (landing.flight ? 'fly' : 'drop') : undefined)

  const slot = (s: Step, left: number, w: number) => {
    const on = at >= 0 && stepKey(s) === stepKey(steps[at])
    return (
      <Pressable
        key={stepKey(s)}
        testID={`gym-plate-slot-${s.exIdx}-${s.setIdx}`}
        onPress={() => onSelect(s)}
        accessibilityRole={WEB_BUTTON}
        accessibilityLabel={spoken(s)}
        accessibilityState={{ selected: on }}
        {...(web ? { 'aria-pressed': on } : {})}
        style={{ position: 'absolute', top: 0, left, width: w, height }}
      >
        {set(s).completed
          ? <Edge source={source(s)} small={small} arrive={arrival(s)} />
          : <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height, opacity: on ? 1 : planned }}><Planned small={small} /></View>}
        {on && (editing || !set(s).completed) ? <Ring width={w} small={small} /> : null}
        {label(shortName(s), on)}
      </Pressable>
    )
  }

  const pitch = Math.min(64, (width - 92) / Math.max(1, steps.length))
  const apart = steps.length <= APART && pitch >= TARGET
  let end = 40
  const slots: React.ReactNode[] = []
  if (apart) {
    for (const s of steps) {
      slots.push(slot(s, end - pitch / 2, pitch))
      end += pitch
    }
  } else {
    const done = steps.filter((s, i) => i !== at && set(s).completed)
    const todo = steps.filter((s, i) => i !== at && !set(s).completed)
    const gap = Math.min(plate(small).w * PACKED, (width - 170) / steps.length)
    const pack = (list: Step[], name: string, to: Step) => {
      if (!list.length) return
      const w = Math.max(56, list.length * gap + 6)
      const off = (w - (list.length - 1) * gap) / 2
      slots.push(
        <Pressable
          key={name}
          onPress={() => onSelect(to)}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={name}
          style={{ position: 'absolute', top: 0, left: end, width: w, height }}
        >
          {list.every((s) => !set(s).completed) ? (
            <View needsOffscreenAlphaCompositing style={{ position: 'absolute', top: 0, left: 0, width: w, height, opacity: planned }}>
              {list.map((s, i) => <Planned key={stepKey(s)} left={off + i * gap} small={small} />)}
            </View>
          ) : list.map((s, i) => (set(s).completed
            ? <Edge key={stepKey(s)} left={off + i * gap} source={source(s)} small={small} arrive={arrival(s)} />
            : <Planned key={stepKey(s)} left={off + i * gap} small={small} />))}
          {label(name, false)}
        </Pressable>,
      )
      end += w + 4
    }
    end = 14
    // Each press on the done ones goes one set further back.
    const before = editing && at >= 0 ? steps.slice(0, at).filter((s) => set(s).completed) : done
    pack(done, t('gym.plate.done', { count: done.length }), before[before.length - 1] ?? done[done.length - 1])
    if (at >= 0) {
      slots.push(slot(steps[at], end, TARGET + 2))
      end += TARGET + 8
    }
    pack(todo, t('gym.plate.toGo', { count: todo.length }), todo.find((s) => steps.indexOf(s) > at) ?? todo[0])
    end += 20
  }

  return (
    <View
      testID="gym-set-bar"
      role="group"
      accessibilityLabel={t('gym.labels.sets')}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height, marginHorizontal: -20 }}
    >
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -6, top: small ? 19.5 : 29, height: 12, width: Math.min(end + 2, width - 6), borderRadius: 6, backgroundColor: ink.bar }, rod]} />
      {slots}
    </View>
  )
}
