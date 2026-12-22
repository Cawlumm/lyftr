import type { Dispatch, SetStateAction } from 'react'
import { convertFormExercises } from '@lyftr/shared'
import type { DayDraft } from '../components/programs/types'

// A form holds weights as typed, so it says which unit they are in. When the account's unit turns
// out to be another, the form is converted in the same render: no save can read the old numbers
// with the new unit.
export function useFormInUnit<T extends { unit: string }>(
  form: T,
  setForm: Dispatch<SetStateAction<T>>,
  unit: string,
  convert: (form: T, from: string, to: string) => T,
) {
  if (form.unit !== unit) setForm((f) => (f.unit === unit ? f : { ...convert(f, f.unit, unit), unit }))
}

// The same for a program form, whose sets sit under its days.
export function useProgramFormInUnit<T extends { unit: string; days: DayDraft[] }>(form: T, setForm: Dispatch<SetStateAction<T>>, unit: string) {
  useFormInUnit(form, setForm, unit, (f, from, to) => ({
    ...f,
    days: f.days.map((d) => ({ ...d, exercises: convertFormExercises(d.exercises, from, to) })),
  }))
}
