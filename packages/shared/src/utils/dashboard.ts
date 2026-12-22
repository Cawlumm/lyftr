import type { Program, ProgramDay } from '../types'
import { dayAfter, isDayStartable, todaysDay } from './programUtils'
import { i18n } from '../i18n'

// Time-of-day greeting on the dashboard, as the whole sentence: "Good morning, Sam" is not
// "Good morning" + ", " + name, because word order and punctuation belong to the language.
// Takes the current time rather than reading the clock itself, so the caller controls when
// "now" is sampled — and so this is testable without faking timers.
//
// `name` is what useDisplayName returned, which is never empty: with neither a name nor an
// email it is the common.anonymousName word. That word means "no name", and the sentence for it is
// its own ('Buenos días', not 'Buenos días, usuario'), picked with the 'anonymous' context.
export function greeting(now: Date, name?: string): string {
  const h = now.getHours()
  const band = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
  const anonymous = !name || name === i18n.t('common.anonymousName')
  return i18n.t(`home.greeting.${band}`, { name, context: anonymous ? 'anonymous' : undefined })
}

// The "up next" card: the first program whose day-for-today actually has exercises.
// Programs are scanned in order, so an earlier program wins a tie — matching the
// order they're listed on the Programs screen.
export function nextStartableDay(programs: Program[]): { program: Program; day: ProgramDay } | null {
  for (const p of programs) {
    const day = todaysDay(p)
    if (isDayStartable(day)) return { program: p, day }
  }
  return null
}

// The workout to do next, counting finished ones still waiting to upload: the server's own due day
// does not know about those, and Home would offer the same workout again.
export function nextPlannedDay(
  programs: Program[],
  queued: { program_id?: number | null; program_day_id?: number | null; started_at?: string }[],
): { program: Program; day: ProgramDay } | null {
  const due = nextStartableDay(programs)
  if (!due) return null
  const last = queued
    .filter((q) => q.program_id === due.program.id && q.program_day_id != null)
    .reduce<(typeof queued)[number] | null>((a, b) => (!a || String(b.started_at) > String(a.started_at) ? b : a), null)
  const trained = last && (due.program.days ?? []).find((d) => d.id === last.program_day_id)
  return { program: due.program, day: (trained && dayAfter(due.program, trained)) || due.day }
}
