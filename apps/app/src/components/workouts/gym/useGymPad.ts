import { useRef, useState } from 'react'
import { displayToLbs, displayWeight, trackingTypeOf, unitKnown, useTranslation, weightShort } from '@lyftr/shared'
import type { TFunction } from 'i18next'
import { useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { numberRule } from '../../ui/numberRule'
import { createPad, type PadField, type PadSource } from '../../ui/padState'
import { valueText, type SetField } from '../SetFields'
import { commitPlateNumber, plateFields } from './SetPlate'

/** One number of one set, on the plate or in the list. */
export const gymFieldId = (exIdx: number, setIdx: number, field: SetField) => `${exIdx}:${setIdx}:${field}`

const NAMES = { weight: 'common.weightName', reps: 'gym.labels.repsName', distance: 'gym.labels.distanceName', duration: 'gym.labels.timeName' } as const

/** A typed value into the session: weight in the person's unit, the rest as stored. */
export function writeSetValue(exIdx: number, setIdx: number, field: SetField, value: number) {
  const store = useWorkoutSession.getState()
  if (field === 'reps') store.updateSet(exIdx, setIdx, 'actual_reps', value)
  else if (field === 'weight') store.updateSet(exIdx, setIdx, 'actual_weight', displayToLbs(value, useSettingsStore.getState().settings.weight_unit))
  else store.updateSet(exIdx, setIdx, field, value)
}

type Focus = (exIdx: number, setIdx: number, field: SetField) => void

function parts(id: string) {
  const [i, j, field] = id.split(':')
  return { exIdx: Number(i), setIdx: Number(j), field: field as SetField }
}

// Read from the stores each time, so eight presses in one frame each see the one before.
function fieldAt(id: string, t: TFunction, focus?: Focus): PadField | undefined {
  const { exIdx, setIdx, field } = parts(id)
  const row = useWorkoutSession.getState().session?.exercises[exIdx]
  const set = row?.sets[setIdx]
  if (!row || !set) return undefined
  const state = useSettingsStore.getState()
  const unit = unitKnown(state) ? weightShort(state.settings.weight_unit) : ''
  if (!unit && (field === 'weight' || field === 'distance')) return undefined
  // A running clock is not typed into.
  if (field === 'duration' && set.timer_started_at != null) return undefined
  const rule = field === 'weight' ? numberRule('weight', { unit, equipment: row.exercise.equipment })
    : field === 'reps' ? numberRule('reps')
      : field === 'distance' ? numberRule('distance', { unit })
        : { mode: 'clock' as const, max: 86400 }
  const value = field === 'duration' ? (set.duration ? String(set.duration) : '')
    : valueText(field, { weight: displayWeight(set.actual_weight, unit), reps: set.actual_reps, distance: set.distance }, unit)
  return {
    rule,
    value,
    name: t(NAMES[field]),
    set: (next) => commitPlateNumber(field, next, unit, (f, v) => writeSetValue(exIdx, setIdx, f, v)),
    focus: focus && (() => focus(exIdx, setIdx, field)),
  }
}

const after: PadSource['next'] = (id) => {
  const { exIdx, setIdx, field } = parts(id)
  const row = useWorkoutSession.getState().session?.exercises[exIdx]
  if (!row) return null
  const fields = plateFields(trackingTypeOf(row.exercise))
  const next = fields[fields.indexOf(field) + 1]
  return next ? gymFieldId(exIdx, setIdx, next) : null
}

/** The workout's pad: its numbers, weight first, then on to the reps or the time. */
export function useGymPad() {
  const { t } = useTranslation()
  const words = useRef(t)
  words.current = t
  const [pad] = useState(() => {
    // Where there are real fields, the page says how to get into one.
    const focus = { current: undefined as Focus | undefined }
    const made = createPad({ get: (id) => fieldAt(id, words.current, focus.current), next: after })
    const { open, replace } = made
    // Going to a number, or starting it over, ends the one before it (utils/carryWeight.ts).
    const settled = <A extends unknown[]>(run: (...args: A) => void) => (...args: A) => { useWorkoutSession.getState().settleWeight(); run(...args) }
    return Object.assign(made, { focus, open: settled(open), replace: settled(replace) })
  })
  return pad
}

export type GymPad = ReturnType<typeof useGymPad>
