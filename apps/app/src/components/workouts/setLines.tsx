import { useState } from 'react'
import {
  displayToMeters, displayWeight, distanceUnitLabel, metersToDisplay, resolveWeightLbs, setInputs, useTranslation,
  weightShort, type TrackingType,
} from '@lyftr/shared'
import { NumberLine } from '../ui/NumberLine'
import { numberRule, type NumberRule } from '../ui/numberLine'

// The numbers of sets being changed in a sheet, the one set of a finished workout or the targets of
// a program's exercise. What was typed is kept with the unit it was typed in, and everything else is
// drawn from the stored value in the unit of now: a unit learnt or corrected under the sheet
// changes how a number reads and never what it weighs.

const TIME_RULE: NumberRule = { step: 5, min: 0, max: 86400, mode: 'clock' }
const DISTANCE_RULE: NumberRule = { step: 0.1, min: 0, max: 620, mode: 'decimal' }

export type Line = 'weight' | 'reps' | 'duration' | 'distance'
export const LINES: readonly Line[] = ['weight', 'distance', 'reps', 'duration']

/** Stored values: pounds, seconds, metres. */
export type Stored = Record<Line, number>
export type Typed = Partial<Record<Line, { text: string; unit: string }>>

const shown = (line: Line, value: number, unit: string): string =>
  String(line === 'weight' ? displayWeight(value, unit) : line === 'distance' ? Math.round(metersToDisplay(value, unit) * 100) / 100 : value)

/** What to store: the stored value itself unless another was typed, so nothing is re-rounded. */
export function storedOf(line: Line, stored: number, typed: Typed): number {
  const t = typed[line]
  if (!t || t.text === shown(line, stored, t.unit)) return stored
  if (line === 'weight') return resolveWeightLbs(t.text || '0', stored, t.unit)
  if (line === 'distance') return displayToMeters(parseFloat(t.text) || 0, t.unit)
  return Math.round(Number(t.text) || 0)
}

/** What a line reads. */
export function textOf(line: Line, stored: number, typed: Typed, unit: string): string {
  const t = typed[line]
  if (t && t.unit === unit) return t.text
  return shown(line, storedOf(line, stored, typed), unit)
}

/** What is asked for: what the exercise's type asks, and what a set already holds. */
export function asked(type: TrackingType, sets: readonly Stored[]): Record<Line, boolean> {
  const has = setInputs(type)
  return Object.fromEntries(LINES.map((l) => [l, has[l] || sets.some((s) => s[l] > 0)])) as Record<Line, boolean>
}

/** One line of the sheet. */
export function SetLine({ line, value, onChange, unit, equipment, locked, typing, onTypingChange }: {
  line: Line
  value: string
  onChange: (next: string) => void
  unit: string
  equipment?: string
  locked: boolean
  typing: boolean
  onTypingChange: (typing: boolean) => void
}) {
  const { t } = useTranslation()
  const rule = line === 'weight' ? numberRule('weight', { unit, equipment })
    : line === 'distance' ? { ...DISTANCE_RULE, max: unit === 'kg' ? 1000 : DISTANCE_RULE.max }
      : line === 'reps' ? numberRule('reps') : TIME_RULE
  const words = {
    weight: [t('common.weightName'), weightShort(unit)],
    distance: [t('workouts.page.distanceName'), distanceUnitLabel(unit)],
    reps: [t('workouts.page.repsName'), t('workouts.page.reps')],
    duration: [t('workouts.page.timeName'), t('workouts.page.time')],
  }[line]
  return (
    <NumberLine
      rule={rule}
      value={value}
      onChange={onChange}
      name={words[0]}
      unit={words[1]}
      locked={locked}
      typing={typing}
      onTypingChange={onTypingChange}
      size={line === 'weight' || line === 'distance' ? 54 : 32}
    />
  )
}

/** Which line is being typed into. */
export function useTyping<T extends string = Line>() {
  const [typing, setTyping] = useState<T | null>(null)
  return { typing, setTyping, on: (line: T) => (open: boolean) => setTyping(open ? line : null) }
}
