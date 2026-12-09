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
