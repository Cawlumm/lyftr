import { useCallback, useState } from 'react'
import { displayToLbs, displayWeight, resolveWeightLbs } from '@lyftr/shared'

interface Entry {
  /** What the box holds, in `unit`. */
  text: string
  unit: string
  /** The exact stored weight behind a filled box, while its text is left alone. */
  lbs?: number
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
      if (!(parseFloat(e.text) > 0)) return { text: e.text, unit }
      const lbs = toLbs(e)
      return { text: String(displayWeight(lbs, unit)), unit, lbs }
    })
  }
  const type = useCallback((text: string) => setEntry((e) => ({ text, unit: e.unit })), [])
  const fill = useCallback((lbs: number) => setEntry((e) => ({ text: String(displayWeight(lbs, e.unit)), unit: e.unit, lbs })), [])
  return { text: entry.text, lbs: entry.lbs, type, fill, toLbs: () => toLbs(entry) }
}
