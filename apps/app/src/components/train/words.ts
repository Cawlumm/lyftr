// Words History and Plan share.

/** The duration mask's digits (`h mm ss`, filled from the right) as a clock: 14:15, 1:02:09. */
export function clock(digits: string): string {
  const d = digits.padStart(3, '0')
  const s = d.slice(-2)
  const m = d.slice(-4, -2)
  const h = d.slice(0, -4)
  return h ? `${h}:${m.padStart(2, '0')}:${s}` : `${Number(m)}:${s}`
}
