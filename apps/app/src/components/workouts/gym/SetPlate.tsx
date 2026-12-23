import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, Platform, Pressable, Text, TextInput, View, useWindowDimensions, type TextInputInstance } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { clampValue, distanceUnitLabel, formatDuration, maxWeight, setInputs, useTranslation, type TrackingType } from '@lyftr/shared'
import { NumberField, KEYBOARD_DONE_ID } from '../../ui'
import { Timer, TimerOff } from '../../ui/icons'
import { WEB_BUTTON } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useMotion } from '../../../lib/useMotion'
import { useUnitKnown } from '../../../lib/useUnitKnown'
import { haptic } from '../../../lib/haptics'
import { GYM_SET as M } from '../../../theme/lyftrMotion'
import { UnitLock } from '../../settings/UnitQuestion'
import { useDistanceText, parseField, valueText, type SetField, type SetFieldValues } from '../SetFields'
import { useRunningSeconds } from './useRunningSeconds'
import { useDurationText } from '../../ui/useDurationText'
import { FACE, SHADOW, SIGN, type PlateColour } from './art'
import type { Landing } from './SetBar'

/** The order the numbers stand on the plate, top first. Which there are is setInputs' business. */
const ORDER: SetField[] = ['weight', 'distance', 'reps', 'duration']
export const plateFields = (type: TrackingType): SetField[] => ORDER.filter((f) => setInputs(type)[f])

const SIZE = 360

// A press is one step; holding runs, in double steps after a dozen. onPress and onLongPress rather
// than the touch going down, so a scroll that starts on a grip changes nothing and a screen
// reader's activation is a press like any other.
function Grip({ label, value, x, y, tall, up, onStep, onHold }: {
  label: string
  /** The number it changes, as a screen reader says it. */
  value: string
  x: number; y: number; tall: boolean; up: boolean
  onStep: (big: number) => void
  /** A held grip starts and stops running. */
  onHold?: (on: boolean) => void
}) {
  const run = useRef<ReturnType<typeof setInterval> | null>(null)
  const step = useRef(onStep)
  step.current = onStep
  const held = useRef(onHold)
  held.current = onHold
  const stop = () => {
    if (!run.current) return
    clearInterval(run.current)
    run.current = null
    held.current?.(false)
  }
  useEffect(() => stop, [])
  const press = () => { haptic.tap(); step.current(1) }
  const hold = () => {
    stop()
    held.current?.(true)
    press()
    let n = 0
    run.current = setInterval(() => step.current(++n > M.holdDoubleAfter ? 2 : 1), M.holdEveryMs)
  }
  const h = tall ? 132 : 90
  return (
    <Pressable
      onPress={press}
      onLongPress={hold}
      delayLongPress={M.holdAfterMs}
      onPressOut={stop}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={label}
      // Native only: the web does not allow a value on a button, and the number is read between
      // the two grips there.
      accessibilityValue={{ text: value }}
      className="items-center justify-center rounded-[36px] active:bg-white/20"
      style={{ position: 'absolute', left: x - 37, top: y - h / 2, width: 74, height: h }}
    >
      <Image source={up ? SIGN.plus : SIGN.minus} fadeDuration={0} style={{ width: 29.3, height: 29.3 }} />
    </Pressable>
  )
}

// The room between the grips, and the largest a number is before it runs into the hub.
const NUMBER = { one: { left: 74, most: 75 }, upper: { left: 90, most: 75 }, lower: { left: 90, most: 65 } } as const
const place = (one: boolean, lower: boolean) => NUMBER[one ? 'one' : lower ? 'lower' : 'upper']
const numberSize = (text: string, one: boolean, lower: boolean) => {
  const { left, most } = place(one, lower)
  const ems = [...text].reduce((sum, c) => sum + (/[.,:\s]/.test(c) ? 0.28 : 0.56), 0)
  return Math.min(most, Math.floor((SIZE - left * 2) / Math.max(1, ems)))
}

interface NumberProps {
  field: SetField
  value: SetFieldValues
  unit: string
  target?: string
  onType: (field: SetField, value: number) => void
  one: boolean
  lower: boolean
  ink: string
  inputRef?: (r: TextInputInstance | null) => void
  /** Under UnitLock: read only as well, for a keyboard that gets to it some other way. */
  locked: boolean
  /** A weight added to the body's own: none is a dash, not something to fill in. */
  added: boolean
}

// The number itself is the field: the same buffers and masks as every other set input (#141, #385).
function PlateNumber({ field, value, unit, target, onType, one, lower, ink, inputRef, locked, added }: NumberProps) {
  const { t } = useTranslation()
  const [distance, setDistance] = useDistanceText(value.distance ?? 0, unit)
  const text = field === 'distance' && unit ? distance : valueText(field, value, unit)
  const placeholder = target ?? (field === 'duration' ? '0:00' : field === 'weight' ? (unit && !added ? t('gym.plate.add') : '–') : '0')
  const label = t(({ weight: 'gym.labels.weight', reps: 'gym.labels.reps', distance: 'gym.labels.distance', duration: 'gym.labels.time' } as const)[field])
  // Shown with a full stop while typed and stored; a longer number is drawn smaller, never cut.
  // A time's buffer is its seconds; what is drawn is the clock.
  const drawn = field === 'duration' && value.duration ? formatDuration(value.duration) : text || placeholder
  const style = { fontSize: numberSize(drawn, one, lower), color: ink, height: 86, padding: 0, includeFontPadding: false, fontVariant: ['tabular-nums' as const] }
  const shared = { placeholderColor: `${ink}99`, accessibilityLabel: label, inputAccessoryViewID: KEYBOARD_DONE_ID, style, className: 'w-full text-center font-display' }
  if (field === 'duration') return <DurationNumber seconds={value.duration ?? 0} onChange={(s) => onType(field, s)} placeholder={placeholder} {...shared} />
  return (
    <NumberField
      {...shared}
      inputRef={inputRef}
      disabled={locked}
      inputMode={field === 'reps' ? 'numeric' : 'decimal'}
      value={text}
      placeholder={placeholder}
      maxFontSizeMultiplier={1}
      // The first digit replaces the number. Android does it without a selection: there the selection
      // came back after the first key and ate it (#151).
      selectOnFocus={Platform.OS !== 'android'}
      replaceOnType={Platform.OS === 'android'}
      onChange={(next) => {
        if (field === 'weight' && unit && clampValue(next) > maxWeight(unit)) return false
        if (field === 'distance') setDistance(next)
        onType(field, field === 'reps' ? Math.round(clampValue(next)) : field === 'weight' ? clampValue(next) : parseField(field, next, unit))
      }}
    />
  )
}

function DurationNumber({ seconds, onChange, placeholder, placeholderColor, accessibilityLabel, inputAccessoryViewID, style, className }: {
  seconds: number
  onChange: (s: number) => void
  placeholder: string
  placeholderColor: string
  accessibilityLabel: string
  inputAccessoryViewID: string
  style: object
  className: string
}) {
  const { t } = useTranslation()
  const [text, type, settle] = useDurationText(seconds, onChange)
  return (
    <TextInput
      value={text}
      onBlur={settle}
      onChangeText={type}
      placeholder={placeholder}
      placeholderTextColor={placeholderColor}
      keyboardType="number-pad"
      returnKeyType="done"
      selectTextOnFocus
      maxFontSizeMultiplier={1}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={t('workouts.form.timeHint')}
      inputAccessoryViewID={inputAccessoryViewID}
      style={style}
      className={className}
    />
  )
}

function RunningNumber({ since, base, target, one, ink }: { since: number; base: number; target?: number; one: boolean; ink: string }) {
  const { t } = useTranslation()
  const seconds = useRunningSeconds(since, base)
  const reached = !!target && seconds >= target
  // It goes on past the target; the buzz says it got there.
  useEffect(() => { if (reached) haptic.success() }, [reached])
  const clock = formatDuration(seconds)
  return (
    <Text
      testID="gym-running-clock"
      accessibilityRole="timer"
      accessibilityLabel={`${t('gym.labels.time')} ${clock}`}
      maxFontSizeMultiplier={1}
      className="w-full text-center font-display"
      style={{ color: ink, fontSize: numberSize(clock, one, true), height: 86, fontVariant: ['tabular-nums'] }}
    >
      {clock}
    </Text>
  )
}

interface Props {
  type: TrackingType
  colour: PlateColour
  unit: string
  value: SetFieldValues
  targets: Partial<Record<SetField, string>>
  targetSeconds?: number
  runningSince?: number
  onType: (field: SetField, value: number) => void
  onStep: (field: SetField, direction: number) => void
  /** Remounts the typed buffers when the set on the plate changes. */
  resetKey: string
  weightRef?: (r: TextInputInstance | null) => void
  landing: Landing | null
  /** A stopwatch for a set that is timed beside a distance; a hold is run by the main button. */
  watch?: { running: boolean; onStart: () => void; onStop: () => void }
  /** Marks round the rim. */
  rim?: ReactNode
  repsRef?: (r: TextInputInstance | null) => void
  onHold?: (on: boolean) => void
  /** The exercise needs no weight: what is typed is added to the body's own. */
  added?: boolean
}

// The room the plate last had, so the next one to mount is the right size from its first frame.
let lastRoom: { width: number; height: number } | undefined

// This set's numbers on a felt plate, and the grips that change them. Laid out on a 360 square and
// scaled to the room there is.
export function SetPlate({ type, colour, unit, value, targets, targetSeconds, runningSince, onType, onStep, resetKey, weightRef, repsRef, landing, watch, rim, onHold, added = false }: Props) {
  const { t } = useTranslation()
  const { reduced } = useMotion()
  const known = useUnitKnown()
  const window = useWindowDimensions()
  const [room, setRoom] = useState(() => lastRoom ?? { width: window.width - 40, height: window.width - 40 })
  const scale = Math.max(0.55, Math.min(1, (room.width + 8) / SIZE, room.height / SIZE))
  const fields = plateFields(type)
  const one = fields.length === 1
  const ink = colour === 'blue' ? PLATE.onBlue : PLATE.onFelt

  const press = useSharedValue(1)
  // Only a logging that happens while the plate is here moves it.
  const seen = useRef(landing?.n)
  useEffect(() => {
    if (!landing || landing.n === seen.current) return
    seen.current = landing.n
    if (reduced) return
    press.value = withSequence(withTiming(landing.quick ? M.quickPress : M.press, { duration: M.pressMs }), withSpring(1, M.pressSpring))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing?.n])
  const pressed = useAnimatedStyle(() => ({ transform: [{ scale: scale * press.value }] }), [scale])

  const unitName = (f: SetField) => (f === 'weight' ? (added && unit && !value.weight && !targets.weight ? t('gym.plate.added', { unit }) : unit || t('common.weightName'))
    : f === 'distance' ? (unit ? distanceUnitLabel(unit) : t('gym.labels.distanceName'))
      : f === 'reps' ? t('gym.labels.repsName') : t('gym.labels.timeName'))
  const name = (f: SetField) => t(({ weight: 'common.weightName', reps: 'gym.labels.repsName', distance: 'gym.labels.distanceName', duration: 'gym.labels.timeName' } as const)[f])

  // Each number with its grips is one row, so it is read as minus, number, plus, top row first.
  const row = (field: SetField, lower: boolean) => {
    const locked = !known && (field === 'weight' || field === 'distance')
    const running = field === 'duration' && runningSince != null
    const top = one ? 58 : lower ? 180 : 56
    const height = one ? 220 : lower ? 128 : 124
    // A grip is pressed inside its row only (Android), so the row reaches out to it.
    const left = one ? 8 : 16
    const width = SIZE - left * 2
    // The middle of the grips in the picture, and the captions clear of the hub.
    const gripY = (one ? 180 : lower ? 226 : 134) - top
    const gripX = one ? 46 : 54
    const caption = one ? 216 - top : lower ? 272 - top : 58 - top
    const unitText = (
      <Text key="unit" maxFontSizeMultiplier={1.3} numberOfLines={1} className="text-center font-sans-bold" style={{ position: 'absolute', left: 80, right: 80, top: caption, color: ink, fontSize: one ? 27 : 16 }}>
        {unitName(field)}
      </Text>
    )
    const grip = (up: boolean) => (
      <Grip
        key={up ? 'up' : 'down'}
        value={[field === 'duration' ? formatDuration(value.duration ?? 0) : valueText(field, value, unit) || targets[field] || '0', unitName(field)].join(' ')}
        onHold={onHold}
        label={t(up ? 'common.stepper.increase' : 'common.stepper.decrease', { name: name(field) })}
        x={(up ? SIZE - gripX : gripX) - left}
        y={gripY}
        tall={one}
        up={up}
        onStep={(big) => onStep(field, (up ? 1 : -1) * big)}
      />
    )
    // The hub is 153 to 207 on the 360 square: the digits end over it and start under it, 5 clear.
    const numberTop = (lower ? 193 : 70) - top
    const room = place(one, lower).left
    return (
      <View key={field} style={{ position: 'absolute', left, top, width, height }}>
        <UnitLock locked={locked} className="h-full w-full">
          {lower || one ? null : unitText}
          {running ? null : grip(false)}
          <View key={`${field}-${resetKey}`} style={{ position: 'absolute', left: room - left, width: SIZE - room * 2, top: numberTop }}>
            {running
              ? <RunningNumber since={runningSince} base={value.duration ?? 0} target={targetSeconds} one={one} ink={ink} />
              : <PlateNumber field={field} value={value} unit={unit} target={targets[field]} onType={onType} one={one} lower={lower} ink={ink} inputRef={field === 'weight' ? weightRef : field === 'reps' ? repsRef : undefined} locked={locked} added={added} />}
          </View>
          {running ? null : grip(true)}
          {lower || one ? unitText : null}
        </UnitLock>
      </View>
    )
  }

  const WatchIcon = watch?.running ? TimerOff : Timer
  return (
    <View
      testID="gym-set-plate"
      onLayout={(e) => { lastRoom = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height }; setRoom(lastRoom) }}
      className="min-h-[216px] flex-1 items-center justify-center"
    >
      <Animated.View style={[{ position: 'absolute', width: SIZE, height: SIZE }, pressed]}>
        <Image source={SHADOW} fadeDuration={0} style={{ position: 'absolute', left: -45, top: -45, width: 450, height: 450 }} />
        <Image testID={`gym-plate-${colour}`} fadeDuration={0} source={FACE[one ? 'two' : 'four'][colour]} style={{ position: 'absolute', width: SIZE, height: SIZE }} />
        {rim}
        {fields.map((f, i) => row(f, i > 0))}
        {watch ? (
          <Pressable
            testID="gym-set-timer"
            onPress={() => { haptic.commit(); (watch.running ? watch.onStop : watch.onStart)() }}
            accessibilityRole={WEB_BUTTON}
            accessibilityLabel={t(watch.running ? 'gym.timer.stop' : 'gym.timer.start')}
            className="flex-row items-center justify-center gap-1.5 rounded-full active:bg-white/20"
            style={{ position: 'absolute', left: 100, width: 160, top: 296, height: 50 }}
          >
            <WatchIcon size={18} color={ink} />
            <Text maxFontSizeMultiplier={1.2} className="font-sans-bold text-sm" style={{ color: ink }}>{t(watch.running ? 'gym.timer.stop' : 'gym.timer.start')}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  )
}

/** The plate's place when there is no set to draw: an empty circle with what comes next. */
export function HollowPlate({ title, value }: { title: string; value?: string }) {
  return (
    <View testID="gym-hollow-plate" className="min-h-[216px] flex-1 items-center justify-center">
      <View className="aspect-square h-full max-h-[322px] max-w-full items-center justify-center rounded-full border-[3px] border-dashed border-surface-border bg-surface-raised/60 px-8">
        <Text maxFontSizeMultiplier={1.5} numberOfLines={2} className="text-center font-display text-[27px] text-tx-primary">{title}</Text>
        {value ? <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit className="mt-2 text-center font-display text-[52px] text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>{value}</Text> : null}
      </View>
    </View>
  )
}

export function RimMarks({ share, filling }: { share: number; filling: boolean }) {
  return (
    <View testID="gym-rim" pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', width: SIZE, height: SIZE }}>
      {Array.from({ length: 60 }, (_, i) => (
        <View key={i} style={{ position: 'absolute', left: 178, top: 0, width: 4, height: SIZE, transform: [{ rotate: `${i * 6}deg` }] }}>
          <View style={{ marginTop: 9, height: 10, borderRadius: 2, backgroundColor: PLATE.mark, opacity: (filling ? i < share * 60 : i >= 60 - share * 60) ? 1 : 0.22 }} />
        </View>
      ))}
    </View>
  )
}
