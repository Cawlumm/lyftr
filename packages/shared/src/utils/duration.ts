import { sanitizeNumericInput } from './number'
import { fmtClock } from './workoutSets'

// A duration field is a digit mask, not a clock: digits fill from the right as h mm ss, so
// "90" is 90 s, "130" is 1:30 and "10000" is 1:00:00. Android's decimal-pad has no colon,
// and a mask needs none. Display goes through fmtClock (workoutSets.ts).
const MAX_DIGITS = 6

// Digits only, folded from Arabic-Indic by number.ts's own fold, capped at h mm ss.
export function sanitizeDurationInput(raw: string): string {
  return sanitizeNumericInput(raw, 'numeric').slice(0, MAX_DIGITS)
}

// The server's bound on a set's duration and a program's target (lte=86400).
export const MAX_DURATION_SECONDS = 86400

// A seconds or minutes pair over 59 is carried, never rejected; the total stops at a day.
export function durationDigitsToSeconds(digits: string): number {
  const d = sanitizeDurationInput(digits)
  if (!d) return 0
  const n = d.padStart(MAX_DIGITS, '0')
  const total = Number(n.slice(0, 2)) * 3600 + Number(n.slice(2, 4)) * 60 + Number(n.slice(4, 6))
  return Math.min(MAX_DURATION_SECONDS, total)
}

// The digits that read back as these seconds: 90 -> "130", 3600 -> "10000", 0 -> "".
export function secondsToDurationDigits(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.min(99, Math.floor(s / 3600))
  const n = h * 10000 + Math.floor((s % 3600) / 60) * 100 + (s % 60)
  return n === 0 ? '' : String(n)
}

// Seconds as a reader sees them: m:ss under an hour (fmtClock, as the rest timer shows it),
// h:mm:ss from an hour on.
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 3600) return fmtClock(s)
  const rest = s % 3600
  return `${Math.floor(s / 3600)}:${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`
}

// How a time field's text came about. `mask` is the calculator: digits fill from the right and
// the field shows the clock they mean. `colon` is typed text read left to right as m:ss or
// h:mm:ss, kept as typed so "1:" can become "1:3" and then "1:30".
export type DurationForm = 'mask' | 'colon'
export interface DurationEdit {
  seconds: number
  text: string
  form: DurationForm
  /** The digits typed into a calculator field, which "99" reads back as 1:39 but a colon after it means 99:. */
  digits: string
}

const clockText = (seconds: number) => (seconds > 0 ? formatDuration(seconds) : '')

// The edit that shows these seconds as the calculator would.
export const durationEditOf = (seconds: number): DurationEdit => ({
  seconds, text: clockText(seconds), form: 'mask', digits: secondsToDurationDigits(seconds),
})

// Typed text with letters, spaces and every other character dropped; digits folded to ASCII and
// the colons kept.
function keepDigitsAndColons(raw: string): string {
  return raw.split(':').map((part) => sanitizeNumericInput(part, 'numeric')).join(':')
}

// m:ss or h:mm:ss, or null when it is not one. Seconds and minutes after an hour are 00-59, a
// bare leading part is not capped (100:00 is 100 minutes), the whole stays within a day, and
// an empty part reads as 0 so a half-typed "1:" is still a value.
function parseColonForm(text: string): number | null {
  const parts = text.split(':')
  if (parts.length < 2 || parts.length > 3) return null
  const sub = (p: string) => p.length <= 2 && Number(p || 0) < 60
  const nums = parts.map((p) => Number(p || 0))
  let total: number
  if (parts.length === 2) {
    if (parts[0].length > 4 || !sub(parts[1])) return null
    total = nums[0] * 60 + nums[1]
  } else {
    if (parts[0].length > 2 || !sub(parts[1]) || !sub(parts[2])) return null
    total = nums[0] * 3600 + nums[1] * 60 + nums[2]
  }
  return total > MAX_DURATION_SECONDS ? null : total
}

function maskEdit(raw: string): DurationEdit {
  const digits = sanitizeDurationInput(raw).replace(/^0+/, '')
  return { ...durationEditOf(durationDigitsToSeconds(digits)), digits }
}

// The next state of a time field after the person typed `raw` over `prev`.
//  - Bare digits stay the calculator: "25" is 0:25, and editing the clock it shows keeps filling from the right.
//  - A colon typed after the calculator's clock starts a colon form from the digits typed so
//    far ("100" then ":" is "100:"), and from then on the text is read left to right. Text
//    that arrives whole (a paste) with a colon is read as a colon form too.
//  - A colon form that is not a valid m:ss or h:mm:ss ("99:99", "1:60") is refused: the field
//    keeps what it had.
export function applyDurationInput(raw: string, prev: DurationEdit): DurationEdit {
  const cleaned = keepDigitsAndColons(raw)
  if (!cleaned.includes(':')) return maskEdit(cleaned)
  let text = cleaned
  if (prev.form === 'mask') {
    const typedColon = cleaned === prev.text + ':'
    const pasted = cleaned.length - prev.text.length >= 2
    if (!typedColon && !pasted) return maskEdit(cleaned)
    if (typedColon) text = `${prev.digits}:`
  }
  const seconds = parseColonForm(text)
  return seconds == null ? prev : { seconds, text, form: 'colon', digits: '' }
}
