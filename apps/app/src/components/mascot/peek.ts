// The ask for him to come up at the edge (MascotPeek draws him). No drawing here, so the save path can call it.
export type PeekKind = 'weighIn' | 'food'

let now: { kind: PeekKind; n: number } | null = null
let n = 0
const heard = new Set<() => void>()
const tell = () => heard.forEach((h) => h())
export const subscribePeek = (h: () => void) => {
  heard.add(h)
  return () => { heard.delete(h) }
}
export const readPeek = () => now

/** Call where something was saved. It takes no number: he looks the same whatever was logged. */
export function peek(kind: PeekKind) {
  now = { kind, n: ++n }
  tell()
}

let fed = ''
/** The first food of a day only. */
export function peekFood(day: string) {
  if (fed === day) return
  fed = day
  peek('food')
}

export function peekGone(which: number) {
  if (now?.n !== which) return
  now = null
  tell()
}
