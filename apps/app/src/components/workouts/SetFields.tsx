import { forwardRef, useEffect, useImperativeHandle, useReducer, useRef, useState } from 'react'
import { Platform, Pressable, Text, TextInput, View, useWindowDimensions, type TextInputInstance } from 'react-native'
import {
  distanceUnitLabel, maxWeight, metersToDisplay, parseDistanceInput, sanitizeNumericInput, setInputs,
  useTranslation, formatDuration, formatNumber, type TrackingType,
} from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { useUnitKnown } from '../../lib/useUnitKnown'
import { useDurationText } from '../ui/useDurationText'
import { NO_KEYBOARD } from '../ui/Pad'
import { startOver, useContextPad, useOwnKeys, usePadState, usePadText, type Pad } from '../ui/Pad'
import { inMark, numberRule } from '../ui/numberRule'
import { WEB_BUTTON } from '../ui/interaction'
import { UnitLock } from '../settings/UnitQuestion'
import { semanticInk } from '../../theme/theme'

export type SetField = 'weight' | 'reps' | 'distance' | 'duration'

// Weight in the user's display unit, duration in seconds, distance in meters. Only the
// last two are canonical on purpose: a set row hands them to state exactly as stored.
export interface SetFieldValues {
  weight?: number
  reps?: number
  duration?: number
  distance?: number
}

// The one place that says which inputs a set shows, and in what order: reps, weight,
// distance, time (reps first, as the list always read). Headers and rows both read it, so they cannot shear.
const DURATION: SetField = 'duration'
// What a typed number means here depends on the unit: kg or lb, and km or mi with it.
const inUnits = (f: SetField) => f === 'weight' || f === 'distance'
const FIELD_ORDER: SetField[] = ['reps', 'weight', 'distance', 'duration']
export const setFieldColumns = (type: TrackingType): SetField[] => FIELD_ORDER.filter((f) => setInputs(type)[f])

// Below this a phone cannot fit full headers and comfortable cells in one live row.
export const NARROW_WIDTH = 360
export const useNarrow = () => useWindowDimensions().width < NARROW_WIDTH

// A clock and a distance need more room than a count; the live row's header and cells share this.
const LIVE_FLEX: Record<SetField, number> = { reps: 1, weight: 1.25, distance: 1.4, duration: 1.4 }
export const setColumnFlex = (field: SetField) => LIVE_FLEX[field]
export const FIELD_DECIMALS: Record<'weight' | 'distance' | 'reps', number> = {
  weight: numberRule('weight').decimals ?? 1,
  distance: numberRule('distance').decimals ?? 2,
  reps: 0,
}

const round2 = (n: number) => Math.round(n * 100) / 100
// Only float noise is trimmed (a micro-unit) from the stored meters, not the two decimals the person typed.
const trimNoise = (n: number) => Math.round(n * 1e6) / 1e6

// A field's value as the canonical text its input buffer holds ('' when unset).
export function valueText(field: SetField, v: SetFieldValues, unit: string): string {
  const n = v[field] ?? 0
  // A number in an unknown unit would be a guess.
  if (!(n > 0) || (!unit && inUnits(field))) return ''
  return String(field === 'distance' ? round2(metersToDisplay(n, unit)) : n)
}

// What state gets for a typed value: reps and weight as today (whole / decimal), the
// distance converted to meters, a duration already seconds.
export function parseField(field: SetField, text: string, unit: string): number {
  if (field === 'distance') return trimNoise(parseDistanceInput(text, unit))
  return Number(text) || 0
}

// A minimum height, never a fixed one: at a large font scale the digits need more than 44 and a
// fixed box clips their top. Padding, not line height, centres them.
const CELL_COMFORTABLE = 'min-h-11 w-full rounded-lg border px-2 py-2 text-center font-sans text-[1rem] text-tx-primary'
const CELL_NARROW = 'min-h-11 w-full rounded-lg border px-1 py-2 text-center font-sans text-[0.875rem] text-tx-primary'
const CELL_COMPACT = 'min-h-9 w-full rounded-lg border px-2 py-1 text-center font-sans text-[0.875rem] text-tx-primary'
// Sizes are written out: a named text size brings a line height, and iOS draws an input's text low in it.
// The gym list: the number alone, large, with its unit beside it, in the order of the plate.
const CELL_PLATE = 'min-h-11 min-w-0 flex-1 bg-transparent px-1 py-1 text-right font-display text-[1.25rem] text-tx-primary'
const PLATE_ORDER: SetField[] = ['weight', 'distance', 'reps', 'duration']

export interface SetFieldsHandle {
  /** Focus the row's first input (the previous row's "next" key lands here), or the one named. */
  focus: (field?: SetField) => void
}

interface Props {
  type: TrackingType
  value: SetFieldValues
  onChange: (field: SetField, value: number) => void
  /** The weight unit (kg or lb); distance is km or mi to match. */
  unit: string
  /** Forms are compact (a 36 px cell that selects its text on focus); the live list keeps the 44 px cell, where a tap lands where it was aimed. */
  compact?: boolean
  disabled?: boolean
  placeholders?: Partial<Record<SetField, string>>
  /** Fields whose placeholder asks to be tapped ("Add"), drawn in the accent. */
  invites?: Partial<Record<SetField, boolean>>
  /** Each input's accessibility label (the caller knows the set and exercise). */
  labels?: Partial<Record<SetField, string>>
  /** This set on the page's pad, as "exercise:set"; its numbers are typed there. */
  padRow?: string
  /** The last field's "next" key. Absent means the key reads Done. */
  onNext?: () => void
  /** `plate` is the gym screen's list. */
  look?: 'plate'
  /** A field was tapped or clicked. Not focus alone: Tab passes through fields it has nothing to do with. */
  onPress?: () => void
}

// A set's inputs for an exercise's tracking type, and nothing else: no set number, no done
// button. Every screen that logs or edits a set renders this; none branches on the type.
export const SetFields = forwardRef<SetFieldsHandle, Props>(function SetFields(props, ref) {
  const columns = setFieldColumns(props.type)
  const fields = props.look === 'plate' ? PLATE_ORDER.filter((f) => columns.includes(f)) : columns
  const refs = useRef<(TextInputInstance | null)[]>([])
  const order = useRef(fields)
  order.current = fields
  useImperativeHandle(ref, () => ({ focus: (field) => refs.current[Math.max(0, field ? order.current.indexOf(field) : 0)]?.focus() }), [])
  return <RowFields {...props} fields={fields} refs={refs} />
})

interface RowProps extends Props {
  fields: SetField[]
  refs: { current: (TextInputInstance | null)[] }
}

function RowFields({ fields, refs, value, onChange, unit, compact = false, disabled, placeholders, invites, labels, padRow, onNext, look, onPress }: RowProps) {
  const { colors, accent } = useTheme()
  const { t } = useTranslation()
  const narrow = useNarrow()
  const single = fields.length === 1
  const known = useUnitKnown()
  const context = useContextPad()
  const pad = padRow ? context : null
  const own = useOwnKeys()
  const over = usePadState(pad, (s) => !!s.over && s.at === `${padRow}:weight`)
  // A finished set reads at full contrast, still not editable: no fill, no border, no fade.
  const skin = disabled ? 'border-transparent bg-transparent' : 'border-surface-border/60 bg-surface-overlay'
  return (
    <>
      {fields.map((field, i) => {
        const last = i === fields.length - 1
        const advance = last ? onNext : () => refs.current[i + 1]?.focus()
        const locked = !known && !disabled && inUnits(field)
        const common = {
          inputRef: (r: TextInputInstance | null) => { refs.current[i] = r },
          placeholder: !unit && inUnits(field) ? '–' : placeholders?.[field] ?? (field === 'duration' ? '0:00' : '0'),
          placeholderColor: invites?.[field] ? accent : colors.txMuted,
          accessibilityLabel: labels?.[field],
          accessibilityHint: field === 'duration' ? t('workouts.form.timeHint') : undefined,
          editable: !disabled && !locked,
          className: look ? CELL_PLATE : `${compact ? CELL_COMPACT : narrow ? CELL_NARROW : CELL_COMFORTABLE} ${skin}${single && !compact ? ' max-w-[8rem]' : ''}`,
          selectOnFocus: compact || !!look,
          onPress,
          // With a pad, Enter is the button.
          onNext: pad ? () => pad.submit() : advance,
          returnNext: !!advance,
          onFocus: pad ? () => pad.open(`${padRow}:${field}`) : undefined,
          noKeyboard: !!pad && own && Platform.OS === 'web',
          again: startOver(pad, `${padRow}:${field}`),
          typedOn: pad && own && Platform.OS === 'web' ? { pad, id: `${padRow}:${field}` } : undefined,
        }
        const suffix = !look || field === 'duration' ? '' : field === 'reps' ? t('gym.list.reps')
          : field === 'weight' ? (over ? t('gym.list.most', { max: formatNumber(maxWeight(unit)), unit }) : unit) : unit ? distanceUnitLabel(unit) : ''
        return (
          <View key={field} className={`min-w-0 ${look ? 'flex-row items-center' : single && !compact ? 'items-center' : ''}`} style={{ flex: compact ? 1 : setColumnFlex(field) }}>
            <UnitLock locked={locked} className={look ? 'min-w-0 flex-1' : 'w-full'}>
            {Platform.OS !== 'web' && pad && own && !locked && !disabled
              ? <DrawnCell pad={pad} id={`${padRow}:${field}`} text={field === 'duration' ? (value.duration ? formatDuration(value.duration) : '') : valueText(field, value, unit)} held={field === 'duration' ? String(value.duration ?? '') : valueText(field, value, unit)} clock={field === 'duration'} {...common} />
              : field === 'duration'
              ? <DurationCell {...common} seconds={value.duration ?? 0} onChange={(s) => onChange(DURATION, s)} />
              : (
                <NumberCell
                  {...common}
                  mode={field === 'reps' ? 'numeric' : 'decimal'}
                  decimals={FIELD_DECIMALS[field]}
                  text={valueText(field, value, unit)}
                  tolerance={field === 'distance' ? DISTANCE_TOLERANCE : 0}
                  onChange={(text) => {
                    const n = parseField(field, text, unit)
                    const most = field === 'weight' && !!unit && n > maxWeight(unit)
                    pad?.refuse(most)
                    if (most) return false
                    onChange(field, n)
                  }}
                />
              )}
            </UnitLock>
            {suffix ? <Text maxFontSizeMultiplier={1.4} accessibilityLiveRegion={field === 'weight' ? 'polite' : undefined} className={`font-sans-semibold text-[13px] text-tx-secondary ${field === 'weight' && over ? 'max-w-[54px]' : ''}`}>{suffix}</Text> : null}
          </View>
        )
      })}
    </>
  )
}

interface CellProps {
  inputRef: (r: TextInputInstance | null) => void
  placeholder: string
  placeholderColor: string
  accessibilityLabel?: string
  accessibilityHint?: string
  editable: boolean
  className: string
  selectOnFocus: boolean
  onNext?: () => void
  /** The return key reads Next. */
  returnNext: boolean
  onFocus?: () => void
  noKeyboard: boolean
  again?: object
  onPress?: () => void
  /** A web phone types into this field on our keys. */
  typedOn?: { pad: Pad; id: string }
}

// With our keys on a phone the row's number is drawn, in a pocket while it is the one typed.
function DrawnCell({ pad, id, text, clock, placeholder, placeholderColor, accessibilityLabel, className, held, onPress }: CellProps & { pad: Pad; id: string; text: string; held: string; clock: boolean }) {
  const { colors, accent } = useTheme()
  const at = usePadState(pad, (s) => s.at === id)
  const typed = usePadText(pad, id, held)
  const words = inMark(typed == null || clock ? text : typed)
  const shown = typed === '' ? '' : words || (at && !/\d/.test(placeholder) ? '' : inMark(placeholder))
  return (
    <Pressable
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: shown }}
      onPress={() => { onPress?.(); pad.open(id) }}
      className={`${className} flex-row items-center justify-end`}
      style={{ borderWidth: 2, borderColor: at ? colors.teal : 'transparent' }}
    >
      <Text maxFontSizeMultiplier={1.4} numberOfLines={1} className="shrink font-display text-[1.25rem]" style={{ color: words ? colors.txPrimary : placeholderColor, fontVariant: ['tabular-nums'] }}>{shown}</Text>
      {at ? <View style={{ width: 2, height: 22, marginLeft: 1, backgroundColor: accent }} /> : null}
    </Pressable>
  )
}

function cellProps(p: CellProps) {
  return {
    ref: p.inputRef,
    editable: p.editable,
    onPressIn: p.onPress,
    ...p.again,
    // The browser's: react-native-web's TextInput has no onPressIn.
    ...(Platform.OS === 'web' && { onPointerDown: p.onPress }),
    returnKeyType: p.returnNext ? ('next' as const) : ('done' as const),
    submitBehavior: p.returnNext ? ('submit' as const) : ('blurAndSubmit' as const),
    onFocus: p.onFocus,
    onSubmitEditing: p.onNext,
    selectTextOnFocus: p.selectOnFocus,
    placeholder: inMark(p.placeholder),
    placeholderTextColor: p.placeholderColor,
    accessibilityLabel: p.accessibilityLabel,
    accessibilityHint: p.accessibilityHint,
    className: p.className,
    style: { fontVariant: ['tabular-nums' as const] },
  }
}

// Each row cell owns a text buffer: the parent re-derives the value from a number on every
// keystroke, so typing "12." would otherwise come back as "12" and eat the separator (#141).
// A distance shows two decimals but stores what was typed, so a stored value that sits within half
// of the last shown decimal of the buffer is the buffer's own echo and must not rewrite it.
const DISTANCE_TOLERANCE = 0.005 + 1e-9

function useToleratedText(text: string, tolerance: number): [string, (next: string) => void] {
  const [buffer, setBuffer] = useState(text)
  useEffect(() => {
    const a = parseFloat(buffer) || 0
    const b = parseFloat(text) || 0
    if (Math.abs(a - b) > tolerance) setBuffer(text)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])
  return [buffer, setBuffer]
}

function NumberCell({ text, mode, decimals, tolerance, onChange, ...cell }: CellProps & {
  text: string
  mode: 'numeric' | 'decimal'
  decimals: number
  tolerance: number
  /** Return false to refuse: the field keeps what it showed. */
  onChange: (next: string) => unknown
}) {
  const [buffer, setBuffer] = useToleratedText(text, tolerance)
  // A refused key changes nothing in state, and the field would keep it.
  const [, resync] = useReducer((n: number) => n + 1, 0)
  // A separator just typed is not yet in the stored number.
  const typed = usePadText(cell.typedOn?.pad, cell.typedOn?.id, text)
  return (
    <TextInput
      {...cellProps(cell)}
      value={inMark(cell.typedOn ? typed ?? buffer : buffer)}
      {...(cell.noKeyboard ? NO_KEYBOARD : { keyboardType: mode === 'numeric' ? 'number-pad' as const : 'decimal-pad' as const })}
      onChangeText={(raw) => {
        const v = sanitizeNumericInput(raw, mode, decimals)
        if (onChange(v) === false) resync()
        else setBuffer(v)
      }}
    />
  )
}

function DurationCell({ seconds, onChange, ...cell }: CellProps & { seconds: number; onChange: (s: number) => void }) {
  const [text, type, settle] = useDurationText(seconds, onChange)
  return (
    <TextInput
      {...cellProps(cell)}
      onBlur={settle}
      value={text}
      {...(cell.noKeyboard ? NO_KEYBOARD : { keyboardType: 'number-pad' as const })}
      onChangeText={type}
    />
  )
}

// A large field shows a stored distance to two decimals, but while a typed value is what is stored it keeps the typed text.
export function useDistanceText(meters: number, unit: string): [string, (typed: string) => void] {
  const [typed, setTyped] = useState('')
  const shown = valueText('distance', { distance: meters }, unit)
  return [typed && trimNoise(parseDistanceInput(typed, unit)) === meters ? typed : shown, setTyped]
}

// Where a warm-up set's number would sit: a "W" read as "Warm-up set". Text, not colour alone.
// An amber status tile, so a warm-up is told apart without reading the letter.
export function WarmupMark({ label }: { label?: string }) {
  const { t } = useTranslation()
  const { mode } = useTheme()
  return (
    <View className="h-6 w-6 items-center justify-center rounded-md bg-warning-500/20">
      <Text accessibilityLabel={label ?? t('workouts.set.warmup')} className="font-sans-bold text-sm" style={{ color: semanticInk[mode].warning }}>
        {t('workouts.set.warmupShort')}
      </Text>
    </View>
  )
}
