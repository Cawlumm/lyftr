import { useState } from 'react'

const read = (text: string) => parseInt(text) || 0

// Number fields edited as text over values that can change behind them. A field the person has not
// changed follows the stored value; a changed one keeps what was typed, and `changes` holds only
// those, so a save never writes back a number that was merely on screen.
export function useEditedFields<K extends string>(current: Record<K, number>) {
  const keys = Object.keys(current) as K[]
  const texts = (from: Record<K, number>, kept?: { from: Record<K, number>; text: Record<K, string> }) =>
    Object.fromEntries(keys.map((k) => [k, kept && read(kept.text[k]) !== kept.from[k] ? kept.text[k] : String(from[k])])) as Record<K, string>
  const [form, setForm] = useState(() => ({ from: current, text: texts(current) }))
  if (keys.some((k) => form.from[k] !== current[k])) setForm((f) => ({ from: current, text: texts(current, f) }))

  return {
    text: form.text,
    /** Before a save: an optimistic store shows the new values as stored, so a save that fails would
     *  put the old ones back over what was typed. Calling the result restores the form. */
    hold: () => {
      const before = form
      return () => setForm(before)
    },
    set: (key: K, value: string) => setForm((f) => ({ ...f, text: { ...f.text, [key]: value } })),
    changes: (): Partial<Record<K, number>> =>
      Object.fromEntries(keys.filter((k) => read(form.text[k]) !== form.from[k]).map((k) => [k, read(form.text[k])])) as Partial<Record<K, number>>,
  }
}
