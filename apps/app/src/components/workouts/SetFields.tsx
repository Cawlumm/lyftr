import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react'
import { Text, TextInput, View, useWindowDimensions, type TextInputInstance } from 'react-native'
import { Dumbbell, Repeat, Route, Timer } from '../ui/icons'
import type { LucideIcon } from '../ui/icons'
import {
  applyDurationInput, type DurationEdit, clampStep, clampValue, displayToMeters, durationEditOf, formatDuration,
  metersToDisplay, parseDistanceInput, sanitizeNumericInput, setInputs, setStep,
  useTranslation, MAX_DURATION_SECONDS, type TrackingType,
} from '@lyftr/shared'
import type { TFunction } from 'i18next'
import { AppText, NumberField, StepperTile } from '../ui'
import { useTheme } from '../../theme/useTheme'
import { useUnitKnown } from '../../lib/useUnitKnown'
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

// The column header for a field; `unit` is the weight unit (kg or lb), distance follows it.
// `short` is for narrow phones, where a full header would wrap over two lines.
export function setColumnLabel(field: SetField, unit: string, t: TFunction, short = false): string {
  switch (field) {
    // No unit, none claimed: just the field's name.
    case 'weight': return !unit ? t('workouts.form.weightUnknown') : short ? t('workouts.form.weightShort', { unit }) : t('common.weightWithUnit', { unit })
    case 'reps': return t('workouts.form.reps')
    case 'distance': return !unit ? t('gym.labels.distance') : t(short ? 'workouts.form.distanceShort' : 'workouts.form.distanceWithUnit', { unit: unit === 'kg' ? 'km' : 'mi' })
    case 'duration': return t('workouts.form.time')
  }
}

// A clock and a distance need more room than a count; the live row's header and cells share this.
const LIVE_FLEX: Record<SetField, number> = { reps: 1, weight: 1.25, distance: 1.4, duration: 1.4 }
export const setColumnFlex = (field: SetField) => LIVE_FLEX[field]

const round2 = (n: number) => Math.round(n * 100) / 100
// Only float noise is trimmed (a micro-unit) from the stored meters, never what the person typed: 3.145 km stays 3.145.
const trimNoise = (n: number) => Math.round(n * 1e6) / 1e6

// A field's value as the canonical text its input buffer holds ('' when unset).
function valueText(field: SetField, v: SetFieldValues, unit: string): string {
  const n = v[field] ?? 0
  // A number in an unknown unit would be a guess.
  if (!(n > 0) || (!unit && inUnits(field))) return ''
  return String(field === 'distance' ? round2(metersToDisplay(n, unit)) : n)
}

// What state gets for a typed value: reps and weight as today (whole / decimal), the
// distance converted to meters, a duration already seconds.
function fromText(field: SetField, text: string, unit: string): number {
  if (field === 'distance') return trimNoise(parseDistanceInput(text, unit))
  return Number(text) || 0
}

// A minimum height, never a fixed one: at a large font scale the digits need more than 44 and a
// fixed box clips their top. Padding, not line height, centres them.
const CELL_COMFORTABLE = 'min-h-11 w-full rounded-lg border px-2 py-2 text-center font-sans text-base text-tx-primary'
const CELL_NARROW = 'min-h-11 w-full rounded-lg border px-1 py-2 text-center font-sans text-sm text-tx-primary'
const CELL_COMPACT = 'min-h-9 w-full rounded-lg border px-2 py-1 text-center font-sans text-sm text-tx-primary'

export interface SetFieldsHandle {
  /** Focus the row's first input (the previous row's "next" key lands here). */
  focus: () => void
}

interface Props {
  type: TrackingType
  value: SetFieldValues
  onChange: (field: SetField, value: number) => void
  /** The weight unit (kg or lb); distance is km or mi to match. */
  unit: string
  variant: 'row' | 'tiles'
  /** Row only. Forms are compact (a 36 px cell that selects its text on focus); the live list keeps the 44 px cell, where a tap lands where it was aimed. */
  compact?: boolean
  disabled?: boolean
  placeholders?: Partial<Record<SetField, string>>
  /** Row only: fields whose placeholder asks to be tapped ("Add"), drawn in the accent. */
  invites?: Partial<Record<SetField, boolean>>
  /** Row only: each input's accessibility label (the caller knows the set and exercise). */
  labels?: Partial<Record<SetField, string>>
  inputAccessoryViewID?: string
  /** Row only: the last field's "next" key. Absent means the key reads Done. */
  onNext?: () => void
  /** Tiles only: what the exercise is done with, which sets the size of a weight step. */
  equipment?: string
  /** Tiles only: rendered inside the time tile (the gym-mode timer control). */
  timer?: ReactNode
  /** Tiles only: epoch ms a running set stopwatch started; the time tile then shows the live elapsed clock, read-only. */
  runningSince?: number
  /** Tiles only: remounts the typed buffers when the set on screen changes. */
  resetKey?: string
}

// A set's inputs for an exercise's tracking type, and nothing else: no set number, no done
// button. Every screen that logs or edits a set renders this; none branches on the type.
export const SetFields = forwardRef<SetFieldsHandle, Props>(function SetFields(props, ref) {
  const { type, variant } = props
  const fields = setFieldColumns(type)
  const refs = useRef<(TextInputInstance | null)[]>([])
  useImperativeHandle(ref, () => ({ focus: () => refs.current[0]?.focus() }), [])
  return variant === 'row'
    ? <RowFields {...props} fields={fields} refs={refs} />
    : <TileFields {...props} fields={fields} />
})

interface RowProps extends Props {
  fields: SetField[]
  refs: { current: (TextInputInstance | null)[] }
}

function RowFields({ fields, refs, value, onChange, unit, compact = false, disabled, placeholders, invites, labels, inputAccessoryViewID, onNext }: RowProps) {
  const { colors, accent } = useTheme()
  const { t } = useTranslation()
  const narrow = useNarrow()
  const single = fields.length === 1
  const known = useUnitKnown()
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
          className: `${compact ? CELL_COMPACT : narrow ? CELL_NARROW : CELL_COMFORTABLE} ${skin}${single && !compact ? ' max-w-[8rem]' : ''}`,
          selectOnFocus: compact,
          inputAccessoryViewID,
          onNext: advance,
        }
        return (
          <View key={field} className={`min-w-0 ${single && !compact ? 'items-center' : ''}`} style={{ flex: compact ? 1 : setColumnFlex(field) }}>
            <UnitLock locked={locked} className="w-full">
            {field === 'duration'
              ? <DurationCell {...common} seconds={value.duration ?? 0} onChange={(s) => onChange(DURATION, s)} />
              : (
                <NumberCell
                  {...common}
                  mode={field === 'reps' ? 'numeric' : 'decimal'}
                  text={valueText(field, value, unit)}
                  tolerance={field === 'distance' ? DISTANCE_TOLERANCE : 0}
                  onChange={(text) => onChange(field, fromText(field, text, unit))}
                />
              )}
            </UnitLock>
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
  inputAccessoryViewID?: string
  onNext?: () => void
}

function cellProps(p: CellProps) {
  return {
    ref: p.inputRef,
    editable: p.editable,
    returnKeyType: p.onNext ? ('next' as const) : ('done' as const),
    submitBehavior: p.onNext ? ('submit' as const) : ('blurAndSubmit' as const),
    onSubmitEditing: p.onNext,
    selectTextOnFocus: p.selectOnFocus,
    inputAccessoryViewID: p.inputAccessoryViewID,
    placeholder: p.placeholder,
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

function NumberCell({ text, mode, tolerance, onChange, ...cell }: CellProps & {
  text: string
  mode: 'numeric' | 'decimal'
  tolerance: number
  onChange: (next: string) => void
}) {
  const [buffer, setBuffer] = useToleratedText(text, tolerance)
  return (
    <TextInput
      {...cellProps(cell)}
      value={buffer}
      keyboardType={mode === 'numeric' ? 'number-pad' : 'decimal-pad'}
      onChangeText={(raw) => {
        const v = sanitizeNumericInput(raw, mode)
        setBuffer(v)
        onChange(v)
      }}
    />
  )
}

// Time is a digit mask (digits fill from the right as h mm ss, so "130" reads 1:30) until a
// colon is typed, after which the text is read left to right as m:ss or h:mm:ss. The text
// typed is the field's own buffer; it is rewritten only when the seconds change from outside
// (a stepper, a stopwatch). A refused edit puts the previous text back.
// Leaving the field shows the stored value in its own notation ("100:00" reads 1:40:00).
// The latest edit lives in a ref too, so two changes in one render each read the one before.
function useDurationText(seconds: number, onChange: (s: number) => void): [string, (raw: string) => void, () => void] {
  const [edit, setEdit] = useState(() => durationEditOf(seconds))
  const latest = useRef(edit)
  const put = (next: DurationEdit) => { latest.current = next; setEdit(next) }
  useEffect(() => {
    if (latest.current.seconds !== seconds) put(durationEditOf(seconds))
  }, [seconds])
  const type = (raw: string) => {
    const next = applyDurationInput(raw, latest.current)
    put({ ...next })
    if (next.seconds !== seconds) onChange(next.seconds)
  }
  return [edit.text, type, () => put(durationEditOf(latest.current.seconds))]
}

function DurationCell({ seconds, onChange, ...cell }: CellProps & { seconds: number; onChange: (s: number) => void }) {
  const [text, type, settle] = useDurationText(seconds, onChange)
  return (
    <TextInput
      {...cellProps(cell)}
      onBlur={settle}
      value={text}
      keyboardType="number-pad"
      onChangeText={type}
    />
  )
}

const TILE_ICONS: Record<SetField, LucideIcon> = { weight: Dumbbell, reps: Repeat, distance: Route, duration: Timer }

// The tile's field shows a stored distance to two decimals, but while a typed value is what is stored it keeps the typed text.
function useDistanceTileText(meters: number, unit: string): [string, (typed: string) => void] {
  const [typed, setTyped] = useState('')
  const shown = valueText('distance', { distance: meters }, unit)
  return [typed && trimNoise(parseDistanceInput(typed, unit)) === meters ? typed : shown, setTyped]
}

function TileFields({ type, equipment, fields, value, onChange, unit, disabled = false, placeholders, inputAccessoryViewID, timer, runningSince, resetKey = '' }: Props & { fields: SetField[] }) {
  const { t } = useTranslation()
  const [distanceText, setDistanceTyped] = useDistanceTileText(value.distance ?? 0, unit)
  const known = useUnitKnown()

  const step = (field: SetField, delta: number) => {
    if (field === 'reps') onChange('reps', Math.round(clampStep(value.reps ?? 0, delta, { min: 0 })))
    else if (field === 'weight') onChange('weight', clampStep(value.weight ?? 0, delta, { min: 0 }))
    else if (field === 'duration') onChange('duration', Math.min(MAX_DURATION_SECONDS, Math.max(0, (value.duration ?? 0) + delta)))
    else onChange('distance', displayToMeters(clampStep(round2(metersToDisplay(value.distance ?? 0, unit)), delta, { min: 0 }), unit))
  }

  const stepOf = (field: SetField) => setStep(field, { equipment, unit, cardio: setInputs(type).distance })

  return (
    <View className="w-full flex-row items-stretch gap-3">
      {fields.map((field) => {
        const label = field === 'reps' ? t('gym.labels.reps') : field === 'duration' ? t('gym.labels.time') : setColumnLabel(field, unit, t)
        const name = t(({ weight: 'common.weightName', reps: 'gym.labels.repsName', distance: 'gym.labels.distanceName', duration: 'gym.labels.timeName' } as const)[field])
        const placeholder = !unit && inUnits(field) ? '–' : placeholders?.[field] ?? (field === 'duration' ? '0:00' : '0')
        const key = `${field}-${resetKey}`
        const locked = !known && !disabled && inUnits(field)
        return (
          <View key={field} className="flex-1">
            <UnitLock locked={locked} className="grow">
            <StepperTile icon={TILE_ICONS[field]} label={label} name={name} step={stepOf(field)} disabled={disabled || locked || (field === DURATION && runningSince != null)} onStep={(d) => step(field, d)}>
              {field === 'duration' ? (
                runningSince != null
                  ? <RunningClock since={runningSince} base={value.duration ?? 0} />
                  : <TileDuration key={key} seconds={value.duration ?? 0} onChange={(s) => onChange(DURATION, s)} placeholder={placeholder} disabled={disabled} accessibilityLabel={t('gym.labels.time')} accessibilityHint={t('workouts.form.timeHint')} inputAccessoryViewID={inputAccessoryViewID} />
              ) : (
                <NumberField
                  key={key}
                  inputMode={field === 'reps' ? 'numeric' : 'decimal'}
                  value={field === 'distance' && unit ? distanceText : valueText(field, value, unit)}
                  onChange={(text) => {
                    if (field === 'distance') setDistanceTyped(text)
                    onChange(field, field === 'reps' ? Math.round(clampValue(text)) : field === 'weight' ? clampValue(text) : fromText(field, text, unit))
                  }}
                  placeholder={placeholder}
                  disabled={disabled || locked}
                  accessibilityLabel={field === 'distance' ? t('gym.labels.distance') : t(field === 'reps' ? 'gym.labels.reps' : 'gym.labels.weight')}
                  inputAccessoryViewID={inputAccessoryViewID}
                  selectOnFocus={false}
                />
              )}
              {field === 'duration' && runningSince == null && !disabled
                ? <AppText variant="caption" color="muted" className="text-center">{t('gym.labels.timeFormat')}</AppText>
                : null}
              {field === 'duration' ? timer : null}
            </StepperTile>
            </UnitLock>
          </View>
        )
      })}
    </View>
  )
}

// The live clock of a running stopwatch, in the value's place. Elapsed is re-derived from the
// stamp each tick; it is a timer role, not a live region, so nothing is announced per second.
function RunningClock({ since, base }: { since: number; base: number }) {
  const { accent } = useTheme()
  const { t } = useTranslation()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  const clock = formatDuration(Math.min(MAX_DURATION_SECONDS, base + Math.max(0, Math.round((now - since) / 1000))))
  return (
    <Text
      testID="gym-running-clock"
      accessibilityRole="timer"
      accessibilityLabel={`${t('gym.labels.time')} ${clock}`}
      className="w-full py-1 text-center font-display-heavy text-3xl"
      style={{ color: accent, fontVariant: ['tabular-nums'] }}
    >
      {clock}
    </Text>
  )
}

// NumberField's look for a clock: the same big borderless number, fed by the digit mask.
function TileDuration({ seconds, onChange, placeholder, disabled, accessibilityLabel, accessibilityHint, inputAccessoryViewID }: {
  seconds: number
  onChange: (s: number) => void
  placeholder: string
  disabled: boolean
  accessibilityLabel: string
  accessibilityHint: string
  inputAccessoryViewID?: string
}) {
  const { colors } = useTheme()
  const [text, type, settle] = useDurationText(seconds, onChange)
  return (
    <TextInput
      value={text}
      onBlur={settle}
      editable={!disabled}
      placeholder={placeholder}
      placeholderTextColor={colors.txMuted}
      keyboardType="number-pad"
      returnKeyType="done"
      selectTextOnFocus
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      inputAccessoryViewID={inputAccessoryViewID}
      onChangeText={type}
      className={`w-full rounded-lg py-1 text-center font-display-heavy text-3xl text-tx-primary ${disabled ? 'opacity-40' : ''}`}
      style={{ fontVariant: ['tabular-nums'] }}
    />
  )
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
