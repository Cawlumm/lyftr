import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Image, Platform, Pressable, Text, TextInput, View, useWindowDimensions, type ImageSourcePropType } from 'react-native'
import * as Haptics from 'expo-haptics'
import { sanitizeNumericInput, useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { UnitLock } from '../settings/UnitQuestion'
import { Icon } from './Icon'
import { Minus, Plus, type LucideIcon } from './icons'
import { interactive } from './interaction'
import { NumberKeys } from './NumberKeys'
import { useDurationText } from './useDurationText'
import { RollingDigits } from './RollingDigits'
import { decimalMark, showValue, stepValue, typeKey, type NumberRule } from './numberLine'
import { SHEET_SOFT } from './sheetColors'

// Hold to run on: the wait before it starts, the pace, and the pace once it has gone a while.
export const HOLD = { delay: 380, every: 95, fast: 45, after: 12 } as const

// A digit of the display face against its size, for making a long number fit.
const DIGIT = 0.62
// What stays clear inside each side of a window.
const FRAME_AIR = 13

// A keyboard to type on and a screen reader both get an ordinary field, without our keys.
function useOwnKeys() {
  const [reader, setReader] = useState(false)
  useEffect(() => {
    if (Platform.OS === 'web') return
    AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => {})
    const listening = AccessibilityInfo.addEventListener('screenReaderChanged', setReader)
    return () => listening?.remove()
  }, [])
  if (Platform.OS !== 'web') return !reader
  return !window.matchMedia?.('(pointer: fine)').matches
}

/** A thing the number stands in the window of, such as a scale: its picture at the size shown,
 *  where the window is, and how far down it the minus and plus sit. */
export interface NumberWindow {
  source: ImageSourcePropType
  width: number
  height: number
  box: { left: number; top: number; width: number; height: number }
  nudge: { top: number; width: number; height: number }
}

// Ink on the dark window of an object, in both themes.
const WINDOW_INK = { number: '#F1F8FF', unit: '#B9CCE6' } as const

interface Props {
  window?: NumberWindow
  rule: NumberRule
  /** Canonical, as the store keeps it. */
  value: string
  onChange: (next: string) => void
  /** What it is, inside a sentence: "weight", "reps". */
  name: string
  unit: string
  /** While typing, the keys stand under the number; the sheet hides what they push out. */
  typing: boolean
  onTypingChange: (typing: boolean) => void
  /** The unit is not known yet: no number, no unit, and a press asks (UnitLock). */
  locked?: boolean
  size?: number
  /** On a page rather than a sheet: minus and plus on its margins, in line with its fields. */
  flush?: boolean
}

// One number of a sheet: the digits on the sheet's middle axis whatever their length, the unit
// hanging beside them, minus and plus at the edges, a tap to type.
export function NumberLine({ rule, value, onChange, name, unit, typing, onTypingChange, locked = false, size = 54, window: frame, flush = false }: Props) {
  const { t } = useTranslation()
  const { colors, isDark, accent } = useTheme()
  const { fontScale } = useWindowDimensions()
  // Large text: the unit goes under the number, which stays in the middle.
  // In a window there is no room under it: the unit stays beside.
  const stacked = fontScale >= 1.6 && !frame
  const ownKeys = useOwnKeys()
  const [room, setRoom] = useState(0)
  const [unitWidth, setUnitWidth] = useState(0)
  const [change, setChange] = useState({ direction: 1 as 1 | -1, roll: true })
  const fresh = useRef(true)
  const latest = useRef(value)
  latest.current = value

  const shownUnit = locked ? '' : unit
  const read = showValue(value, rule.mode, rule.fixed)
  // A time keeps the digits typed and shows them as a clock, never as its seconds.
  const clock = rule.mode === 'clock'
  const [time, typeTime] = useDurationText(clock ? Math.round(Number(value)) || 0 : 0, (seconds) => {
    latest.current = String(seconds)
    onChange(latest.current)
  })
  const text = locked ? '–' : !typing ? read : clock ? time : value.replace('.', decimalMark())
  const shown = locked ? '–' : typing && !clock ? text : read
  const framed = frame && !typing
  // A window has a frame for the unit to run into.
  const free = room - (stacked ? 0 : unitWidth * 2) - (framed ? FRAME_AIR * 2 : 0)
  const fit = room > 0 && free > 0 ? Math.min(size, Math.floor(free / (Math.max(1, shown.length) * DIGIT))) : size

  const step = (direction: 1 | -1, held: boolean) => {
    const next = stepValue(latest.current, direction, rule)
    if (next === latest.current) return
    latest.current = next
    setChange({ direction, roll: !held })
    Haptics.selectionAsync().catch(() => {})
    onChange(next)
  }

  const type = () => {
    fresh.current = true
    onTypingChange(true)
  }
  const key = (k: string) => {
    const next = typeKey(latest.current, k, fresh.current, rule.mode)
    fresh.current = false
    latest.current = next
    onChange(next)
  }

  const unitText = (ghost: boolean) => (
    <Text
      testID={ghost ? 'number-ghost' : 'number-unit'}
      accessibilityElementsHidden
      importantForAccessibility="no"
      aria-hidden
      maxFontSizeMultiplier={1.6}
      onLayout={ghost ? undefined : (e) => setUnitWidth(e.nativeEvent.layout.width)}
      className={`font-sans-semibold text-[15px] text-tx-secondary ${stacked ? '' : ghost ? 'pr-1.5' : 'pl-1.5'}`}
      style={ghost ? { opacity: 0 } : framed ? { color: WINDOW_INK.unit } : undefined}
    >
      {shownUnit}
    </Text>
  )

  // With our keys on a phone the number is drawn, not a field: an iPhone brings its own keyboard up for
  // any field that has the focus, whatever showSoftInputOnFocus says, and two pads stood on the screen.
  const drawn = ownKeys && Platform.OS !== 'web'
  const digits = typing && drawn ? (
    <View accessible accessibilityLabel={[name, unit].filter(Boolean).join(', ')} accessibilityValue={{ text }} className="flex-row items-center">
      <Text maxFontSizeMultiplier={1.3} className="font-display text-tx-primary" style={{ fontSize: fit, fontVariant: ['tabular-nums'], ...(fresh.current && text ? { backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] } : {}) }}>{text}</Text>
      <View style={{ width: 2.5, height: fit * 0.8, marginLeft: 2, borderRadius: 2, backgroundColor: accent }} />
    </View>
  ) : typing ? (
    <TextInput
      autoFocus
      accessibilityLabel={[name, unit].filter(Boolean).join(', ')}
      value={text}
      selectTextOnFocus
      inputMode={ownKeys && Platform.OS === 'web' ? 'none' : rule.mode === 'decimal' ? 'decimal' : 'numeric'}
      returnKeyType="done"
      onSubmitEditing={() => onTypingChange(false)}
      onChangeText={(raw) => {
        fresh.current = false
        if (clock) { typeTime(raw); return }
        const next = sanitizeNumericInput(raw, rule.mode === 'decimal' ? 'decimal' : 'numeric')
        latest.current = next
        onChange(next)
      }}
      maxFontSizeMultiplier={1.3}
      className="p-0 text-center font-display text-tx-primary"
      style={{ fontSize: fit, width: Math.max(2, text.length + 0.5) * fit * DIGIT, fontVariant: ['tabular-nums'] }}
    />
  ) : (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <RollingDigits text={shown} size={fit} color={framed ? WINDOW_INK.number : colors.txPrimary} roll={change.roll} direction={change.direction} />
    </View>
  )

  const axis = (
    <View className={stacked ? 'items-center' : 'flex-row items-baseline justify-center'}>
      {stacked ? null : unitText(true)}
      {digits}
      {unitText(false)}
    </View>
  )

  const adjust = Platform.OS === 'web' ? { accessibilityRole: 'button' as const } : {
    accessibilityRole: 'adjustable' as const,
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
      if (e.nativeEvent.actionName === 'activate') type()
      else step(e.nativeEvent.actionName === 'increment' ? 1 : -1, true)
    },
  }

  const number = typing ? axis : (
    <Pressable
      accessibilityLabel={t('numberLine.type', { name, value: shown, unit: shownUnit })}
      onPress={type}
      disabled={locked}
      className={`${framed ? 'h-full' : 'min-h-[58px]'} items-center justify-center rounded-2xl active:opacity-60 ${interactive('hover:opacity-80')}`}
      {...adjust}
    >
      {axis}
    </Pressable>
  )

  return (
    <UnitLock locked={locked}>
      <View className={`min-h-[64px] flex-row ${framed ? 'items-start justify-center px-3' : `items-center ${flush ? '' : 'px-[22px]'}`}`}>
        {typing ? null : <Nudge icon={Minus} label={t('common.stepper.decrease', { name })} disabled={locked} size={framed ? frame.nudge : undefined} onStep={(held) => step(-1, held)} />}
        {framed ? (
          <View className="min-w-0 flex-1 items-center">
            <View style={{ width: frame.width, height: frame.height }}>
              <Image source={frame.source} resizeMode="stretch" style={{ position: 'absolute', width: frame.width, height: frame.height }} />
              <View testID="number-window" style={{ position: 'absolute', ...frame.box }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
                {number}
              </View>
            </View>
          </View>
        ) : (
          <View className="min-w-0 flex-1" onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
            {typing ? axis : number}
          </View>
        )}
        {typing ? null : <Nudge icon={Plus} label={t('common.stepper.increase', { name })} disabled={locked} size={framed ? frame.nudge : undefined} onStep={(held) => step(1, held)} />}
      </View>
      {typing && ownKeys ? <NumberKeys decimal={rule.mode === 'decimal'} onKey={key} /> : null}
    </UnitLock>
  )
}

// Minus or plus: one press is one step, a hold runs on until the finger lifts.
function Nudge({ icon, label, disabled, size, onStep }: { icon: LucideIcon; label: string; disabled: boolean; size?: NumberWindow['nudge']; onStep: (held: boolean) => void }) {
  const { isDark, colors } = useTheme()
  const run = useRef<ReturnType<typeof setTimeout>>(undefined)
  const step = useRef(onStep)
  step.current = onStep
  const stop = () => clearTimeout(run.current)
  useEffect(() => stop, [])
  const hold = () => {
    let count = 0
    const go = () => {
      step.current(true)
      count += 1
      run.current = setTimeout(go, count > HOLD.after ? HOLD.fast : HOLD.every)
    }
    go()
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => step.current(false)}
      onLongPress={hold}
      delayLongPress={HOLD.delay}
      onPressOut={stop}
      style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'], marginTop: size?.top, width: size?.width ?? 72, height: size?.height ?? 50 }}
      className={`items-center justify-center rounded-full active:scale-95 ${disabled ? 'opacity-40' : ''} ${interactive('hover:opacity-80', { disabled })}`}
    >
      <Icon icon={icon} size="lg" color={colors.txPrimary} />
    </Pressable>
  )
}
