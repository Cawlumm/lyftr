import type { TFunction } from 'i18next'
import { finishSummary, formatNumber, weightShort, type ActiveSession, type FinishSummary } from '@lyftr/shared'

// "42 min · 12 sets · 8,450 lb": the finish sheet's line above its sentence. A session with no
// reps x weight (cardio, bodyweight) drops the volume rather than showing "0 lb"; under a
// minute drops the duration rather than showing "0 min".
export function finishSummaryLine(t: TFunction, s: FinishSummary, unit: string): string {
  return [
    s.minutes > 0 ? t('workouts.card.minutes', { minutes: formatNumber(s.minutes, { decimals: 0, grouped: true }) }) : '',
    t('common.count.sets', { count: s.sets }),
    s.volume > 0 ? `${formatNumber(s.volume, { grouped: true })} ${unit}` : '',
  ].filter(Boolean).join(' · ')
}

// The line for a running session, or '' when no working set is done (a warm-ups-only session has
// no headline on purpose: its sheet says the warm-ups are saved).
export function sessionFinishLine(t: TFunction, session: ActiveSession, weightUnit: string, endedAt = Date.now()): string {
  const elapsed = session.started_at ? (endedAt - new Date(session.started_at).getTime()) / 1000 : 0
  const summary = finishSummary(session.exercises, weightUnit, elapsed)
  return summary ? finishSummaryLine(t, summary, weightShort(weightUnit)) : ''
}
