import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { Check } from './icons'
import { interactive, webToggle } from './interaction'
import { CHOICE } from './objects/hues'
import { SoftEllipse } from './SoftEllipse'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { EASING } from '../../theme/motion'
import { useTheme } from '../../theme/useTheme'

// What every option of onboarding shares, whatever its shape (ChoiceTile, ChoiceRow): one press, one
// role, one haptic, one way of being picked.

// The motion of a pick (spec: outline 180ms, check pop 220ms, object lift 240ms).
const OUTLINE_MS = 180
const POP_MS = 220
const LIFT_MS = 240

export interface ChoiceProps {
  label: string
  detail?: string
  selected: boolean
  onPress: () => void
  /** `radio` picks one of a group, `checkbox` any of them. */
  control?: 'radio' | 'checkbox'
  disabled?: boolean
  testID?: string
}

interface Pick {
  ring: SharedValue<number>
  pop: SharedValue<number>
  lift: SharedValue<number>
}
const PickContext = createContext<Pick | null>(null)

/** The pick's colour: navy ink on the light theme, the soft cyan on the dark. */
export function usePickInk() {
  const { isDark, colors, brand } = useTheme()
  return { sel: isDark ? brand.cyanLight : colors.txPrimary, selInk: isDark ? colors.base : colors.txInverse }
}

interface ChoiceShellProps extends ChoiceProps {
  radius: number
  minHeight: number
  /** Which way the fill runs, from the picture to the words. */
  fill: 'down' | 'left' | 'right'
  /** Nothing but the raised surface until it is picked. */
  plain?: boolean
  children: ReactNode
}
const RUN = {
  down: { start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 } },
  left: { start: { x: 1, y: 0.5 }, end: { x: 0, y: 0.5 } },
  right: { start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } },
} as const

// The option itself: the whole of it is the target. A pick fills it, draws a 2.5px outline, and gives
// its marks and picture (ChoiceMark, ChoiceArt) their cue. All of it is transform and opacity, and none
// of it moves under reduced motion. It carries no copy of its own.
export function Choice({ label, detail, selected, onPress, control = 'radio', disabled = false, testID, radius, minHeight, fill, plain = false, children }: ChoiceShellProps) {
  const { isDark, colors } = useTheme()
  const { reduced } = useMotion()
  const { sel } = usePickInk()
  const tint = CHOICE[isDark ? 'dark' : 'light']
  const ring = useSharedValue(selected ? 1 : 0)
  const pop = useSharedValue(selected ? 1 : 0)
  const lift = useSharedValue(selected ? 1 : 0)

  useEffect(() => {
    const to = selected ? 1 : 0
    if (reduced) {
      ring.value = to
      pop.value = to
      lift.value = to
      return
    }
    ring.value = withTiming(to, { duration: OUTLINE_MS, easing: EASING.enter })
    pop.value = withTiming(to, { duration: POP_MS, easing: Easing.out(Easing.back(1.8)) })
    lift.value = withTiming(to, { duration: LIFT_MS, easing: EASING.enter })
  }, [selected, reduced, ring, pop, lift])
  const on = useAnimatedStyle(() => ({ opacity: ring.value }))

  const press = () => {
    if (disabled) return
    // Any tick of a checkbox, but not a radio that is already on.
    if (control === 'checkbox' || !selected) haptic.select()
    onPress()
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole={control}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      accessibilityState={{ checked: selected, selected, disabled }}
      disabled={disabled}
      onPress={press}
      {...webToggle(selected, press)}
      className={`active:opacity-90 ${interactive('', { disabled, inset: true })}`}
      style={{ flexGrow: 1, minHeight, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.raised, opacity: disabled ? 0.5 : 1 }}
    >
      {plain ? null : <LinearGradient pointerEvents="none" colors={[tint.rest, colors.raised]} locations={[0, 0.7]} {...RUN[fill]} style={StyleSheet.absoluteFill} />}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, on]}>
        <LinearGradient colors={[tint.picked[0], tint.picked[1]]} {...RUN[fill]} style={{ flex: 1 }} />
      </Animated.View>
      <PickContext.Provider value={{ ring, pop, lift }}>{children}</PickContext.Provider>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderColor: tint.edge }]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 2.5, borderColor: sel }, on]} />
    </Pressable>
  )
}

const usePick = () => {
  const pick = useContext(PickContext)
  if (!pick) throw new Error('ChoiceMark and ChoiceArt belong inside a Choice')
  return pick
}

/** The control in the option's top right corner. `quiet`: nothing there until it is picked. */
export function ChoiceMark({ size = 24, inset = 12, quiet = false }: { size?: number; inset?: number; quiet?: boolean }) {
  const { colors } = useTheme()
  const { sel, selInk } = usePickInk()
  const { ring, pop } = usePick()
  const on = useAnimatedStyle(() => ({ opacity: ring.value }))
  const check = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 1.6), transform: [{ scale: interpolate(pop.value, [0, 1], [0.4, 1]) }] }))
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: inset, right: inset, width: size, height: size }}>
      {quiet ? null : <View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1.75, borderColor: colors.txMuted }]} />}
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, backgroundColor: sel, alignItems: 'center', justifyContent: 'center' }, on]}>
        <Animated.View style={check}><Check size={size * 0.62} color={selInk} strokeWidth={3.4} /></Animated.View>
      </Animated.View>
    </View>
  )
}

/** The option's picture, `size` square, standing in its own light on its own floor. A pick lifts it. */
export function ChoiceArt({ size, floor = true, children }: { size: number; floor?: boolean; children: ReactNode }) {
  const { isDark } = useTheme()
  const tint = CHOICE[isDark ? 'dark' : 'light']
  const { lift } = usePick()
  const lifted = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(lift.value, [0, 1], [0, -8]) },
      { rotate: `${interpolate(lift.value, [0, 1], [0, -3])}deg` },
      { scale: interpolate(lift.value, [0, 1], [1, 1.08]) },
    ],
  }))
  const light = { width: size * 1.2, height: size * 1.1 }
  const shadow = { width: size * 0.72, height: size * 0.13 }
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <SoftEllipse {...light} color={tint.light} opacity={tint.lightOpacity} style={{ left: (size - light.width) / 2, top: (size - light.height) / 2 }} />
      {floor ? <SoftEllipse {...shadow} color={tint.shadow} opacity={tint.shadowOpacity} style={{ left: (size - shadow.width) / 2, top: size * 0.92 - shadow.height / 2 }} /> : null}
      <Animated.View style={lifted}>{children}</Animated.View>
    </View>
  )
}

// The labelled set a list of options sits in: a radio group for a screen reader when one may be
// picked, a labelled group (the checkboxes' parent) when several may.
export function ChoiceGroup({ label, multiple = false, children }: { label: string; multiple?: boolean; children: ReactNode }) {
  return (
    <View accessibilityRole={multiple ? 'group' : 'radiogroup'} accessibilityLabel={label} className="gap-3">
      {children}
    </View>
  )
}
