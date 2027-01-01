import type { ViewInstance } from 'react-native'
import { durationDigitsToSeconds } from '@lyftr/shared'
import { createStore } from 'zustand/vanilla'
import { typeKey, type NumberRule } from './numberRule'

// The one number pad's state: which number is being typed, what it reads, and whether the next key
// replaces it. Screens give it their fields; none keeps a copy of this.

export interface PadField {
  /** How it is typed and where it stops. */
  rule: Pick<NumberRule, 'mode' | 'max' | 'decimals'>
  /** As numberRule keeps it: canonical, '' when there is no number. */
  value: string
  /** Return false to refuse. */
  set: (next: string) => unknown
  /** What it is, inside "Next, reps". */
  name: string
  /** Where it stands, for scrolling it into sight. */
  view?: () => ViewInstance | null
  /** Where there is a real field (screen reader, computer), the way into it. */
  focus?: () => void
}

export interface PadState {
  /** The number being typed; null with the pad away. */
  at: string | null
  /** What was typed since; null while the field's own value still stands, and the next key replaces it. */
  text: string | null
  /** The number that text made, as the field was given it (for a time, seconds from the digits). */
  of?: number
  /** The last key would have made it more than its limit, and was not taken. */
  over?: boolean
}

export interface PadSource {
  get: (id: string) => PadField | undefined
  /** The number typed after this one, if any. */
  next: (id: string) => string | null
}

/** What was typed, while it is still the field's number: a unit converted under it, or a value
 *  set from elsewhere, wins over the typed text. */
export const typedNow = ({ text, of }: Pick<PadState, 'text' | 'of'>, value: string): string | null =>
  text != null && of === Number(value) ? text : null

export function createPad(source: PadSource) {
  const store = createStore<PadState>(() => ({ at: null, text: null }))
  // The text before the last key, for a pull that starts on one.
  let before: { text: string | null; value: string } | null = null
  const field = () => {
    const { at } = store.getState()
    return at == null ? undefined : source.get(at)
  }
  const following = () => {
    const { at } = store.getState()
    const next = at == null ? null : source.next(at)
    return next != null && source.get(next) ? next : null
  }
  const pad = {
    store,
    get: source.get,
    /** The main button's own action, which Enter runs on the last number. */
    action: { current: undefined as (() => void) | undefined },
    open: (id: string) => {
      // A tap on the number being typed starts it over.
      if (store.getState().at === id) { pad.replace(); return }
      if (!source.get(id)) return
      before = null
      store.setState({ at: id, text: null, over: false })
    },
    close: () => {
      before = null
      if (store.getState().at != null) store.setState({ at: null, text: null, over: false })
    },
    /** The number was changed some other way (a grip, plus or minus): the next key replaces it. */
    replace: () => {
      before = null
      const { text, over } = store.getState()
      if (text != null || over) store.setState({ text: null, over: false })
    },
    /** A real field says whether what was typed into it is over the limit. */
    refuse: (over: boolean) => {
      if (!!store.getState().over !== over) store.setState({ over })
    },
    key: (key: string) => {
      const at = field()
      if (!at) return
      // Read from the store, never from a render: two thumbs are faster than one.
      const text = typedNow(store.getState(), at.value)
      const { mode, decimals, max } = at.rule
      const next = typeKey(text ?? at.value, key, text == null, mode, decimals)
      // A time's digits are turned into seconds here, once, and never back.
      const number = mode === 'clock' ? String(durationDigitsToSeconds(next)) : next
      const was = mode === 'clock' ? at.value : text ?? at.value
      if (Number(number) > max) { pad.refuse(true); return }
      if (at.set(number) === false) return
      before = { text, value: was }
      store.setState({ text: next, of: Number(number), over: false })
    },
    undoKey: () => {
      const at = field()
      if (!at || !before) return
      at.set(before.value)
      store.setState({ text: before.text, of: Number(before.value), over: false })
      before = null
    },
    nextName: (): string | undefined => {
      const next = following()
      return next == null ? undefined : source.get(next)!.name
    },
    /** To the next number; false when this is the last. */
    next: (): boolean => {
      const next = following()
      if (next == null) return false
      pad.open(next)
      source.get(next)!.focus?.()
      return true
    },
    submit: () => {
      if (pad.next()) return
      const run = pad.action.current
      if (run) run()
      else pad.close()
    },
  }
  return pad
}

export type Pad = ReturnType<typeof createPad>
