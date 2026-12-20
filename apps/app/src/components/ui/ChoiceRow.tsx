import { useEffect, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import * as Haptics from 'expo-haptics'
import { Check } from './icons'
import { AppText } from './Typography'
import { interactive, webToggle } from './interaction'
import { HUES, type Hue } from './objects/hues'
import { useTheme } from '../../theme/useTheme'
import { useMotion } from '../../lib/useMotion'
import { EASING } from '../../theme/motion'

export type ChoiceSize = 'lg' | 'md' | 'sm'

// Row height, the object's box, and how far the text keeps clear of it.
const SIZE = {
  lg: { height: 100, object: 104, nameClass: 'text-[21px]', right: -4, bottom: -8 },
  md: { height: 80, object: 84, nameClass: 'text-[19px]', right: -4, bottom: -6 },
  // The small row's object is nearly its own height: it may only touch the edge, or a standing figure loses its legs.
  sm: { height: 64, object: 66, nameClass: 'text-[17px]', right: -2, bottom: -3 },
} as const

const RADIUS = 24
const CHECK = 26
// The motion of a pick (spec: outline 180ms, check pop 220ms, object lift 240ms).
const OUTLINE_MS = 180
const POP_MS = 220
const LIFT_MS = 240

interface Props {
  label: string
  detail?: string
  selected: boolean
  onPress: () => void
  /** `radio` picks one of a group, `checkbox` any of them. */
  control?: 'radio' | 'checkbox'
  size?: ChoiceSize
  /** The wash behind the object; omit for a plain row. */
  hue?: Hue
  /** The clay object, drawn at the right edge and running off it. Decorative: the label names the row. */
  object?: ReactNode
  disabled?: boolean
  testID?: string
}

// The option row of the onboarding questions: the control on the left, the name and one line
// under it, the object bleeding off the right edge on a hue wash. A pick draws a 2.5px outline
// and a check, and lifts the object. All of it moves on transform and opacity only, and not at
// all under reduced motion. The row is the whole 44px+ target; it carries no copy of its own.
export function ChoiceRow({ label, detail, selected, onPress, control = 'radio', size = 'lg', hue, object, disabled = false, testID }: Props) {
  const { isDark, colors, brand } = useTheme()
  const motion = useMotion()
  const dim = SIZE[size]
  const ring = useSharedValue(selected ? 1 : 0)
  const pop = useSharedValue(selected ? 1 : 0)
  const lift = useSharedValue(selected ? 1 : 0)

  useEffect(() => {
    const to = selected ? 1 : 0
    if (motion.reduced) {
      ring.value = to
      pop.value = to
      lift.value = to
      return
    }
    ring.value = withTiming(to, { duration: OUTLINE_MS, easing: EASING.enter })
    pop.value = withTiming(to, { duration: POP_MS, easing: Easing.out(Easing.back(1.8)) })
    lift.value = withTiming(to, { duration: LIFT_MS, easing: EASING.enter })
  }, [selected, motion.reduced, ring, pop, lift])

  const outlineStyle = useAnimatedStyle(() => ({ opacity: ring.value }))
  const fillStyle = useAnimatedStyle(() => ({ opacity: ring.value }))
  const washStyle = useAnimatedStyle(() => ({ opacity: interpolate(ring.value, [0, 1], [0.5, 1]) }))
  const checkStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 1.6), transform: [{ scale: interpolate(pop.value, [0, 1], [0.4, 1]) }] }))
  const objectStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(lift.value, [0, 1], [0, -2]) },
      { translateY: interpolate(lift.value, [0, 1], [0, -8]) },
      { rotate: `${interpolate(lift.value, [0, 1], [6, -3])}deg` },
      { scale: interpolate(lift.value, [0, 1], [1, 1.08]) },
    ],
  }))

  const tint = hue ? HUES[hue][isDark ? 'dark' : 'light'] : null
  // The pick's colour: navy ink on the light theme, the soft cyan on the dark.
  const sel = isDark ? brand.cyanLight : colors.txPrimary
  const selInk = isDark ? colors.base : colors.txInverse
  const role = control === 'checkbox' ? 'checkbox' : 'radio'

  const press = () => {
    if (disabled) return
    if (Platform.OS !== 'web' && (control === 'checkbox' || !selected)) Haptics.selectionAsync().catch(() => {})
    onPress()
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      accessibilityState={{ checked: selected, selected, disabled }}
      disabled={disabled}
      onPress={press}
      {...webToggle(selected, press)}
      className={`active:opacity-90 ${interactive('', { disabled, inset: true })}`}
      style={{
        minHeight: dim.height,
        borderRadius: RADIUS,
        overflow: 'hidden',
        backgroundColor: colors.raised,
        borderWidth: 1,
        borderColor: colors.border,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {tint ? (
        <>
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: tint.fill }, fillStyle]} />
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }, washStyle]}>
            <LinearGradient colors={[`${tint.wash}00`, tint.wash]} start={{ x: 0.38, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
          </Animated.View>
        </>
      ) : null}
      <View className="flex-1 flex-row items-center gap-4 pl-5" style={{ minHeight: dim.height }}>
        <View
          className="items-center justify-center"
          style={{ width: CHECK, height: CHECK, borderRadius: control === 'checkbox' ? 8 : CHECK / 2, borderWidth: 2, borderColor: colors.txMuted }}
        >
          <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', top: -2, right: -2, bottom: -2, left: -2, borderRadius: control === 'checkbox' ? 8 : CHECK / 2, backgroundColor: sel, alignItems: 'center', justifyContent: 'center' }, outlineStyle]}
          >
            <Animated.View style={checkStyle}>
              <Check size={16} color={selInk} strokeWidth={3.2} />
            </Animated.View>
          </Animated.View>
        </View>
        <View className="flex-1 gap-0.5" style={{ paddingRight: Math.round(dim.object * 0.8) }}>
          <AppText variant="heading" className={dim.nameClass} numberOfLines={2}>{label}</AppText>
          {detail ? <AppText variant="caption" className="text-[13px] leading-[17px]" numberOfLines={3}>{detail}</AppText> : null}
        </View>
      </View>
      {object ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', right: dim.right, bottom: dim.bottom, width: dim.object, height: dim.object }, objectStyle]}>
          {object}
        </Animated.View>
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: RADIUS, borderWidth: 2.5, borderColor: sel }, outlineStyle]}
      />
    </Pressable>
  )
}

// The labelled set a list of rows sits in: a radio group for a screen reader when one may be
// picked, a labelled group (the checkboxes' parent) when several may.
export function ChoiceGroup({ label, multiple = false, children }: { label: string; multiple?: boolean; children: ReactNode }) {
  return (
    <View accessibilityRole={multiple ? 'group' : 'radiogroup'} accessibilityLabel={label} className="gap-3">
      {children}
    </View>
  )
}
