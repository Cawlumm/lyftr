// Text as Go measures it, where a JavaScript string method would answer otherwise.

import './marker'

// Unicode's White_Space, which strings.TrimSpace cuts. trim() also cuts U+FEFF and keeps U+0085.
const SPACE = '[\\t-\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]'
const ENDS = new RegExp(`^${SPACE}+|${SPACE}+$`, 'g')

export const trimSpace = (s: string): string => s.replace(ENDS, '')

/** Characters, not UTF-16 units. */
export const runes = (s: string): number => [...s].length

/** UTF-8 bytes. */
export const bytes = (s: string): number =>
  [...s].reduce((n, c) => {
    const code = c.codePointAt(0)!
    return n + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4)
  }, 0)

export const hasControl = (s: string): boolean => /[\u0000-\u001f\u007f-\u009f]/.test(s)

// Letter by letter, so a final sigma folds like any other and ß stays one letter.
// The dotless and the dotted i fold with nothing in Go, where toUpperCase would pair them with i.
const fold = (s: string): string =>
  [...s].map((c) => (c === 'ı' || c === 'İ' || c.toUpperCase().length !== c.length ? c : c.toUpperCase().toLowerCase())).join('')

export const equalFold = (a: string, b: string): boolean => fold(a) === fold(b)
