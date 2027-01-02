import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Image, Platform, Pressable, Text, TextInput, View, useWindowDimensions, type TextInputInstance } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { clampValue, distanceUnitLabel, formatDuration, formatNumber, maxWeight, setInputs, useTranslation, type TrackingType } from '@lyftr/shared'
import { NumberField } from '../../ui'
import { inMark } from '../../ui/numberRule'
import { NO_KEYBOARD } from '../../ui/Pad'
import { startOver, useContextPad, useOwnKeys, usePadState, usePadText, type Pad } from '../../ui/Pad'
import { Timer, TimerOff } from '../../ui/icons'
import { HIDDEN } from '../../ui/hidden'
import { NO_INPUT_OUTLINE, WEB_BUTTON } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useUnitKnown } from '../../../lib/useUnitKnown'
import { haptic } from '../../../lib/haptics'
import { GYM_MOMENT, GYM_SET as M } from '../../../theme/lyftrMotion'
import { UnitLock } from '../../settings/UnitQuestion'
import { FIELD_DECIMALS, useDistanceText, parseField, valueText, type SetField, type SetFieldValues } from '../SetFields'
import { useRunningSeconds } from './useRunningSeconds'
import { useDurationText } from '../../ui/useDurationText'
import { FACE, SHADOW, SIGN, type PlateColour } from './art'
import { hopPlace, turnShare, useTurns } from './hop'
import { useGymMotion } from './moments'
import type { Landing } from './SetBar'

/** The order the numbers stand on the plate, top first. Which there are is setInputs' business. */
const ORDER: SetField[] = ['weight', 'distance', 'reps', 'duration']
export const plateFields = (type: TrackingType): SetField[] => ORDER.filter((f) => setInputs(type)[f])

const SIZE = 360
// The middle of the grips in the picture, from its left (the right ones mirror it) and its top.
const GRIP_X = { one: 46, two: 54 } as const
const GRIP_Y = { one: 180, upper: 134, lower: 226 } as const
const SIGN_SIZE = 29.3
// How much of the plate behind shows over the front one.
const PEEK = GYM_MOMENT.hop.up - (SIZE * (1 - GYM_MOMENT.hop.scale)) / 2

// A press is one step; holding runs, in double steps after a dozen. onPress and onLongPress rather
// than the touch going down, so a scroll that starts on a grip changes nothing and a screen
// reader's activation is a press like any other.
function Grip({ label, value, x, y, tall, up, wide, onStep, onHold }: {
  label: string
  /** The number it changes, as a screen reader says it. */
  value: string
  x: number; y: number; tall: boolean; up: boolean
  /** As wide as it has to be in the plate's own measure to be 44 on a small plate. */
  wide: number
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
      // Wider outwards only, away from the number, with the sign where it was.
      style={{ position: 'absolute', left: up ? x - 37 : x + 37 - wide, top: y - h / 2, width: wide, height: h, paddingLeft: up ? 0 : wide - 74, paddingRight: up ? wide - 74 : 0 }}
    >
      <Image source={up ? SIGN.plus : SIGN.minus} fadeDuration={0} style={{ width: SIGN_SIZE, height: SIGN_SIZE }} />
    </Pressable>
  )
}

// The room between the grips, and the largest a number is before it runs into the hub.
const NUMBER = { one: { left: 74, most: 75 }, upper: { left: 90, most: 75 }, lower: { left: 90, most: 65 } } as const
const place = (one: boolean, lower: boolean) => NUMBER[one ? 'one' : lower ? 'lower' : 'upper']
/** The pocket round a typed number: clear of the captions over and under it. */
const POCKET = 68
// The display face's own line. A phone cuts a text off at a lower box round it unless told its height.
const LINE = 1.26
// A long number gives up a little for the pocket round it.
const pocketed = (size: number, text: string) => (text.length > 3 ? Math.round(size * 0.84) : size)

// What the pocket takes from the room on each side of a drawn number: its padding and its border.
const POCKET_EDGE = 8 + 3

// `taken`: room that is not the number's. Our own keys draw the number inside the pocket, which
// is there (unseen) before it is typed in too; a number sized for the whole room was cut off on
// a phone ("176.4" stood as "17…").
export const numberSize = (text: string, one: boolean, lower: boolean, taken = 0) => {
  const { left, most } = place(one, lower)
  // The display face's tabular digits are 0.59 em wide and its separators 0.3: a guess under
  // that cut the last digit of "182,5" off.
  const ems = [...text].reduce((sum, c) => sum + (/[.,:\s]/.test(c) ? 0.31 : 0.6), 0)
  return Math.min(most, Math.floor((SIZE - left * 2 - taken) / Math.max(1, ems)))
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
  /** What this number is called on the page's pad. */
  padId?: string
  /** Under UnitLock: read only as well, for a keyboard that gets to it some other way. */
  locked: boolean
  /** A weight added to the body's own: none is +0, not something to fill in. */
  added: boolean
}

/** A plate number as typed into the set; false when it is refused. */
export function commitPlateNumber(field: SetField, next: string, unit: string, onType: (field: SetField, value: number) => void): boolean {
  if (field === 'weight' && unit && clampValue(next) > maxWeight(unit)) return false
  onType(field, field === 'reps' ? Math.round(clampValue(next)) : field === 'weight' ? clampValue(next) : field === 'duration' ? Number(next) || 0 : parseField(field, next, unit))
  return true
}

// With our keys on a phone: the number, in a pocket while it is the one typed.
function DrawnNumber({ pad, id, field, text, value, placeholder, label, size, ink }: {
  pad: Pad
  id: string
  field: SetField
  /** The number as held, '' for none; a time as its clock. */
  text: string
  /** As stored in the field: seconds for a time. */
  value: string
  placeholder: string
  label: string
  size: number
  ink: string
}) {
  const at = usePadState(pad, (s) => s.at === id)
  const typed = usePadText(pad, id, value)
  const held = inMark(typed == null || field === 'duration' ? text : typed)
  // While typing never a 0 or a word: the planned number, or nothing.
  const words = !at ? held || inMark(placeholder) : typed === '' ? '' : held || (/\d/.test(placeholder) ? inMark(placeholder) : '')
  const real = at && typed != null ? true : !!text
  const drawn = at ? pocketed(size, words) : size
  return (
    <Pressable
      testID={`gym-number-${field}`}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={label}
      accessibilityValue={{ text: words }}
      onPress={() => pad.open(id)}
      className="w-full items-center justify-center"
      style={{ height: 86 }}
    >
      <View
        testID={at ? 'gym-typed' : undefined}
        className="flex-row items-center justify-center rounded-3xl"
        style={{ height: POCKET, minWidth: 88, paddingHorizontal: POCKET_EDGE - 3, borderWidth: 3, borderColor: at ? PLATE.mark : 'transparent', backgroundColor: at && typed == null ? PLATE.typed : 'transparent' }}
      >
        <Text maxFontSizeMultiplier={1} numberOfLines={1} className="font-display" style={{ fontSize: drawn, height: Math.ceil(drawn * LINE), flexShrink: 0, color: real ? ink : `${ink}99`, includeFontPadding: false, fontVariant: ['tabular-nums'] }}>{words}</Text>
        {at ? <View style={{ width: 3, height: size * 0.7, marginLeft: 2, borderRadius: 2, backgroundColor: ink }} /> : null}
      </View>
    </Pressable>
  )
}

// The number itself is the field: the same buffers and masks as every other set input (#141, #385).
function PlateNumber({ field, value, unit, target, onType, one, lower, ink, inputRef, padId, locked, added }: NumberProps) {
  const { t } = useTranslation()
  const context = useContextPad()
  const own = useOwnKeys()
  const pad = padId ? context : null
  const [distance, setDistance] = useDistanceText(value.distance ?? 0, unit)
  const text = field === 'distance' && unit ? distance : valueText(field, value, unit)
  const typed = usePadText(pad, padId, field === 'duration' ? String(value.duration ?? '') : text)
  const at = usePadState(pad, (s) => s.at === padId)
  const placeholder = target ?? (field === 'duration' ? '0:00' : field === 'weight' && !unit ? '–' : field === 'weight' && added ? '+0' : '0')
  const label = t(({ weight: 'gym.labels.weight', reps: 'gym.labels.reps', distance: 'gym.labels.distance', duration: 'gym.labels.time' } as const)[field])
  // Typed and stored with a full stop, shown with the reader's mark; a longer number is drawn smaller, never cut.
  // A time's buffer is its seconds; what is drawn is the clock.
  const drawn = field === 'duration' && value.duration ? formatDuration(value.duration) : typed ?? (text || placeholder)
  const style = { fontSize: numberSize(drawn, one, lower), color: ink, height: 86, padding: 0, includeFontPadding: false, fontVariant: ['tabular-nums' as const] }
  if (Platform.OS !== 'web' && pad && own && !locked) {
    const held = field === 'duration' ? (value.duration ? formatDuration(value.duration) : '') : text
    return <DrawnNumber pad={pad} id={padId!} field={field} text={held} value={field === 'duration' ? String(value.duration ?? '') : text} placeholder={placeholder} label={label} size={numberSize(drawn, one, lower, POCKET_EDGE * 2)} ink={ink} />
  }
  const shared = {
    placeholderColor: `${ink}99`, accessibilityLabel: label, style, className: 'w-full text-center font-display',
    // A real field: entering it says which number is typed, and Enter is the button.
    onFocus: pad ? () => pad.open(padId!) : undefined,
    onSubmit: pad ? () => pad.submit() : undefined,
    noKeyboard: !!pad && own && Platform.OS === 'web',
    again: startOver(pad, padId),
  }
  // A web phone types on our keys into a real field: the same pocket says which.
  if (Platform.OS === 'web' && shared.noKeyboard && at) Object.assign(shared.style, { height: POCKET, marginTop: (86 - POCKET) / 2, fontSize: pocketed(style.fontSize, drawn), borderWidth: 3, borderRadius: 24, borderColor: PLATE.mark, backgroundColor: typed == null ? PLATE.typed : 'transparent' }, NO_INPUT_OUTLINE)
  if (field === 'duration') return <DurationNumber seconds={value.duration ?? 0} onChange={(s) => onType(field, s)} placeholder={placeholder} inputRef={inputRef} {...shared} />
  return (
    <NumberField
      {...shared}
      inputRef={inputRef}
      disabled={locked}
      inputMode={field === 'reps' ? 'numeric' : 'decimal'}
      decimals={FIELD_DECIMALS[field]}
      // The separator just typed is not yet in the stored number.
      value={typed ?? text}
      placeholder={placeholder}
      maxFontSizeMultiplier={1}
      // The first digit replaces the number. Android does it without a selection: there the selection
      // came back after the first key and ate it (#151).
      selectOnFocus={Platform.OS !== 'android'}
      replaceOnType={Platform.OS === 'android'}
      onChange={(next) => {
        if (field === 'distance') setDistance(next)
        const taken = commitPlateNumber(field, next, unit, onType)
        pad?.refuse(!taken)
        return taken
      }}
    />
  )
}

function DurationNumber({ seconds, onChange, placeholder, placeholderColor, accessibilityLabel, style, className, inputRef, onFocus, onSubmit, noKeyboard, again }: {
  inputRef?: (r: TextInputInstance | null) => void
  onFocus?: () => void
  onSubmit?: () => void
  noKeyboard?: boolean
  again?: object
  seconds: number
  onChange: (s: number) => void
  placeholder: string
  placeholderColor: string
  accessibilityLabel: string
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
      ref={inputRef}
      {...again}
      {...(noKeyboard ? NO_KEYBOARD : { keyboardType: 'number-pad' as const })}
      onFocus={onFocus}
      onSubmitEditing={onSubmit}
      returnKeyType="done"
      selectTextOnFocus
      maxFontSizeMultiplier={1}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={t('workouts.form.timeHint')}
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
  useEffect(() => {
    if (!reached) return
    haptic.success()
    AccessibilityInfo.announceForAccessibility(t('gym.timer.reached'))
    // Once, as it gets there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reached])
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
  /** The real fields, for a keyboard or a screen reader. */
  inputRef?: (field: SetField, r: TextInputInstance | null) => void
  /** This set on the page's pad, as "exercise:set"; its numbers are typed there. */
  padRow?: string
  /** The keys are up, or the phone is very short: the plate may be smaller. */
  compact?: boolean
  landing: Landing | null
  /** A stopwatch for a set that is timed beside a distance; a hold is run by the main button. */
  watch?: { running: boolean; onStart: () => void; onStop: () => void }
  /** Marks round the rim. */
  rim?: ReactNode
  onHold?: (on: boolean) => void
  /** The exercise needs no weight: what is typed is added to the body's own. */
  added?: boolean
  /** The weight is one dumbbell's, not the two together. */
  each?: boolean
  /** In a superset: whose plate this is, of which one, and the plate that waits behind it. */
  member?: { group: number; exIdx: number; behind: PlateColour; /** Its partner is not drawn, for as long as a number is typed. */ alone?: boolean }
}

/** A plate as it was last seen, to go to the back with its numbers on it. */
interface Seen { colour: PlateColour; one: boolean; group?: number; texts: { field: SetField; text: string; unit: string; planned: boolean }[] }

// The plate behind the front one: nothing on it can be pressed or read out.
function StillPlate({ colour, one, texts }: Omit<Seen, 'group'>) {
  const ink = colour === 'blue' ? PLATE.onBlue : PLATE.onFelt
  return (
    <>
      <Image fadeDuration={0} source={FACE[one ? 'two' : 'four'][colour]} style={{ width: SIZE, height: SIZE }} />
      {texts.map(({ field, text, unit, planned }, i) => {
        const lower = i > 0
        const [x, y] = [one ? GRIP_X.one : GRIP_X.two, one ? GRIP_Y.one : lower ? GRIP_Y.lower : GRIP_Y.upper]
        const { left } = place(one, lower)
        return (
          <View key={field} style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
            <Text maxFontSizeMultiplier={1.3} className="text-center font-sans-bold" style={{ position: 'absolute', left: 80, right: 80, top: one ? 216 : lower ? 272 : 52, color: ink, fontSize: one ? 27 : 16 }}>{unit}</Text>
            <View className="items-center justify-center" style={{ position: 'absolute', left, right: left, top: lower ? 193 : 70, height: 86 }}>
              <Text maxFontSizeMultiplier={1} numberOfLines={1} className="font-display" style={{ fontSize: numberSize(text, one, lower), color: planned ? `${ink}99` : ink, includeFontPadding: false, fontVariant: ['tabular-nums'] }}>{text}</Text>
            </View>
            {[SIGN.minus, SIGN.plus].map((sign, k) => <Image key={k} source={sign} fadeDuration={0} style={{ position: 'absolute', left: (k ? SIZE - x : x) - SIGN_SIZE / 2, top: y - SIGN_SIZE / 2, width: SIGN_SIZE, height: SIGN_SIZE }} />)}
          </View>
        )
      })}
    </>
  )
}

const WHOLE = { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE } as const

// The room the plate last had, so the next one to mount is the right size from its first frame.
let lastRoom: { width: number; height: number } | undefined

// This set's numbers on a felt plate, and the grips that change them. Laid out on a 360 square and
// scaled to the room there is.
export function SetPlate({ type, colour, unit, value, targets, targetSeconds, runningSince, onType, onStep, resetKey, inputRef, padRow, compact, landing, watch, rim, onHold, added = false, each = false, member }: Props) {
  const { t } = useTranslation()
  // Typed more than there is: the caption says how much there is.
  const tooMuch = usePadState(useContextPad(), (s) => !!s.over && s.at === `${padRow}:weight`)
  const { still: reduced, less } = useGymMotion()
  const known = useUnitKnown()
  const window = useWindowDimensions()
  const fontScale = window.fontScale
  const [room, setRoom] = useState(() => lastRoom ?? { width: window.width - 40, height: window.width - 40 })
  const scale = Math.max(0.55, Math.min(1, (room.width + 8) / SIZE, room.height / (member && !member.alone ? SIZE + PEEK * 2 : SIZE)))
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

  const unitName = (f: SetField) => (f === 'weight' ? (tooMuch && unit ? t('gym.list.most', { max: formatNumber(maxWeight(unit)), unit }) : added && unit && !value.weight && !targets.weight ? t('gym.plate.added', { unit }) : each && unit ? t('gym.plate.perDumbbell', { unit }) : unit || t('common.weightName'))
    : f === 'distance' ? (unit ? distanceUnitLabel(unit) : t('gym.labels.distanceName'))
      : f === 'reps' ? t('gym.labels.repsName') : t('gym.labels.timeName'))
  const name = (f: SetField) => t(({ weight: 'common.weightName', reps: 'gym.labels.repsName', distance: 'gym.labels.distanceName', duration: 'gym.labels.timeName' } as const)[f])

  // Each number with its grips is one row, so it is read as minus, number, plus, top row first.
  const row = (field: SetField, lower: boolean) => {
    const locked = !known && (field === 'weight' || field === 'distance')
    const running = field === 'duration' && runningSince != null
    const top = one ? 58 : lower ? 180 : 56
    const height = one ? 220 : lower ? 128 : 124
    // 74 of the plate's 360, and more where the plate is so small that this is under 44.
    const wide = Math.max(74, Math.ceil(44 / scale))
    // A grip is pressed inside its row only (Android), so the row reaches out to it.
    const left = Math.min(one ? 8 : 16, (one ? GRIP_X.one : GRIP_X.two) + 37 - wide)
    const width = SIZE - left * 2
    // The middle of the grips in the picture, and the captions clear of the hub.
    const gripY = (one ? GRIP_Y.one : lower ? GRIP_Y.lower : GRIP_Y.upper) - top
    const gripX = one ? GRIP_X.one : GRIP_X.two
    // Over the upper number the unit stands 6 clear of its line, for a descender over the typed number's
    // pocket, and larger text grows upwards, away from it.
    const caption = one ? 216 - top : lower ? 272 - top : 52 - top - Math.ceil(16 * LINE * (Math.min(fontScale, 1.3) - 1))
    const unitText = (
      <Text key="unit" accessibilityLiveRegion={field === 'weight' ? 'polite' : undefined} maxFontSizeMultiplier={1.3} numberOfLines={1} className="text-center font-sans-bold" style={{ position: 'absolute', left: 80, right: 80, top: caption, color: ink, fontSize: one ? 27 : 16 }}>
        {running && targetSeconds ? t('gym.timer.goal', { time: formatDuration(targetSeconds) }) : unitName(field)}
      </Text>
    )
    const grip = (up: boolean) => (
      <Grip
        key={up ? 'up' : 'down'}
        value={[field === 'duration' ? formatDuration(value.duration ?? 0) : inMark(valueText(field, value, unit) || targets[field] || '0'), unitName(field)].join(' ')}
        onHold={onHold}
        label={t(up ? 'common.stepper.increase' : 'common.stepper.decrease', { name: name(field) })}
        x={(up ? SIZE - gripX : gripX) - left}
        y={gripY}
        tall={one}
        up={up}
        wide={wide}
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
              : <PlateNumber field={field} value={value} unit={unit} target={targets[field]} onType={onType} one={one} lower={lower} ink={ink} inputRef={inputRef ? (r) => inputRef(field, r) : undefined} padId={padRow ? `${padRow}:${field}` : undefined} locked={locked} added={added} />}
          </View>
          {running ? null : grip(true)}
          {lower || one ? unitText : null}
        </UnitLock>
      </View>
    )
  }

  // In a superset the lift just done goes round to the back and its partner comes forward.
  const { turn, at } = useTurns(member?.exIdx, GYM_MOMENT.hop.ms)
  const last = useRef<Seen | null>(null)
  const [gone, setGone] = useState<{ turn: number; plate: Seen | null }>({ turn: 0, plate: null })
  if (gone.turn !== turn) setGone({ turn, plate: member && last.current?.group === member.group ? last.current : null })
  useEffect(() => {
    last.current = {
      colour, one, group: member?.group,
      texts: fields.map((f) => {
        const own = f === 'duration' ? (value.duration ? formatDuration(value.duration) : '') : valueText(f, value, unit)
        return { field: f, text: inMark(own || targets[f] || (f === 'duration' ? '0:00' : '0')), unit: unitName(f), planned: !own }
      }),
    }
  })
  const hops = !!gone.plate && !less
  const forward = useAnimatedStyle(() => {
    const { x, y, scale: by } = hopPlace(hops ? 1 - turnShare(at.value, turn) : 0, -1, SIZE)
    return { transform: [{ translateX: x }, { translateY: y }, { scale: by }] }
  }, [hops, turn])
  const backward = useAnimatedStyle(() => {
    const { x, y, scale: by } = hopPlace(hops ? turnShare(at.value, turn) : 1, 1, SIZE)
    return { transform: [{ translateX: x }, { translateY: y }, { scale: by }] }
  }, [hops, turn])
  // Over the other until they are apart, under it from there.
  const over = useAnimatedStyle(() => ({ opacity: hops && turnShare(at.value, turn) < 0.5 ? 1 : 0 }), [hops, turn])
  const back = gone.plate ?? (member ? { colour: member.behind, one, texts: [] } : null)

  const WatchIcon = watch?.running ? TimerOff : Timer
  return (
    <View
      testID="gym-set-plate"
      onLayout={(e) => { lastRoom = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height }; setRoom(lastRoom) }}
      className={`${compact ? 'min-h-[198px]' : 'min-h-[216px]'} flex-1 items-center justify-center`}
    >
      <Animated.View style={[{ position: 'absolute', width: SIZE, height: SIZE }, pressed]}>
        {member && !member.alone && back ? (
          <Animated.View testID="gym-plate-behind" pointerEvents="none" {...HIDDEN} style={[WHOLE, backward]}><StillPlate {...back} /></Animated.View>
        ) : null}
        <Animated.View style={[WHOLE, forward]}>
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
            style={{ position: 'absolute', left: 100, width: 160, top: one ? 262 : 284, height: 50 }}
          >
            <WatchIcon size={18} color={ink} />
            <Text maxFontSizeMultiplier={1.2} className="font-sans-bold text-sm" style={{ color: ink }}>{t(watch.running ? 'gym.timer.stop' : 'gym.timer.start')}</Text>
          </Pressable>
        ) : null}
        </Animated.View>
        {hops ? (
          <Animated.View pointerEvents="none" {...HIDDEN} style={[WHOLE, over]}><Animated.View style={[WHOLE, backward]}><StillPlate {...gone.plate!} /></Animated.View></Animated.View>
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
