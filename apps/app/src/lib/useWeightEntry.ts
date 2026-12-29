import { useCallback, useState } from 'react'
import { displayToLbs, displayWeight, resolveWeightLbs } from '@lyftr/shared'

interface Entry {
  /** What the box holds, in `unit`. */
  text: string
  unit: string
  /** The exact stored weight behind a filled box, while its text is left alone. */
  lbs?: number
  /** A person put it there: nothing that only arrives may replace it. */
  typed?: boolean
}

const toLbs = ({ text, unit, lbs }: Entry): number =>
  lbs == null ? displayToLbs(parseFloat(text), unit) : resolveWeightLbs(text, lbs, unit)

// A weigh-in box's value. It keeps its meaning when the unit is corrected under it: 100 typed as
// kg is still 100 kg, shown as 220.5 lb and saved as exactly that weight.
export function useWeightEntry(unit: string) {
  const [entry, setEntry] = useState<Entry>({ text: '', unit })
  if (entry.unit !== unit) {
    setEntry((e) => {
      if (e.unit === unit) return e
      if (!(parseFloat(e.text) > 0)) return { ...e, unit }
      const lbs = toLbs(e)
      return { text: String(displayWeight(lbs, unit)), unit, lbs, typed: e.typed }
    })
  }
  const type = useCallback((text: string) => setEntry((e) => ({ text, unit: e.unit, typed: true })), [])
  const fill = useCallback((lbs: number) => setEntry((e) => ({ text: String(displayWeight(lbs, e.unit)), unit: e.unit, lbs })), [])
  // A last weigh-in that arrives, late or changed: it fills the box unless a person has typed in it.
  const offer = useCallback((lbs: number) => setEntry((e) => (e.typed ? e : { text: String(displayWeight(lbs, e.unit)), unit: e.unit, lbs })), [])
  // The box starts over on this text, nobody's typing.
  const clear = useCallback((text: string) => setEntry((e) => ({ text, unit: e.unit })), [])
  // What was typed is saved: the box follows the list again.
  const settle = useCallback(() => setEntry((e) => ({ ...e, typed: false })), [])
  return { text: entry.text, lbs: entry.lbs, type, fill, offer, clear, settle, toLbs: () => toLbs(entry) }
}
