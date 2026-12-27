import { useEffect, useRef, useState } from 'react'
import { applyDurationInput, durationEditOf, type DurationEdit } from '@lyftr/shared'

// A time field's own buffer: digits fill from the right as h mm ss (so "130" reads 1:30) until a
// colon is typed, after which the text is read left to right. The text typed is the field's own; it
// is rewritten only when the seconds change from outside (a stepper, a stopwatch). A refused edit
// puts the previous text back. `settle` shows the stored value in its own notation on leaving.
// The latest edit lives in a ref too, so two changes in one render each read the one before.
export function useDurationText(seconds: number, onChange: (s: number) => void): [string, (raw: string) => void, () => void] {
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
