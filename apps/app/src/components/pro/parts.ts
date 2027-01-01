// The parts of Pro this build sells to this person, in the order the page has them, and what each has
// for free. All numbers are the service's (Grant.free_limits): a limit it does not send is no reason to
// pay, so that part is left out.
import type { FreeLimits, MapSpan, Translate } from '@lyftr/shared'
import { fit } from '../../shop/fit'
import { goals } from '../../shop/goals'

/** 'more' is adding and scanning without an end. */
export type Part = 'week' | 'weights' | 'charts' | 'muscles' | 'goals' | 'more'
/** What the picture of 'more' shows being added. */
export type More = 'programs' | 'exercises' | 'scans'

const OPENS: Record<string, Part | undefined> = {
  week: 'week', weights: 'weights', chart: 'charts', muscles: 'muscles', goal: 'goals', limit: 'more', exercises: 'more', scans: 'more',
}

const mapLimit = ({ muscle_map: map }: FreeLimits): Exclude<MapSpan, 'all'> | null => (map && map !== 'all' ? map : null)

/** `from`: what the person tapped to come here (ProFrom); it comes first. */
export function partsOf(sent: FreeLimits, from?: string): Part[] {
  const there: Part[] = [
    ...(fit && sent.changed_weeks != null ? ['week' as const] : []),
    ...(sent.suggestions != null ? ['weights' as const] : []),
    ...(sent.chart_months != null ? ['charts' as const] : []),
    ...(mapLimit(sent) ? ['muscles' as const] : []),
    ...(goals ? ['goals' as const] : []),
    ...(sent.programs != null || sent.exercises != null || sent.scans_a_day != null ? ['more' as const] : []),
  ]
  const first = OPENS[from ?? '']
  return first && there.includes(first) ? [first, ...there.filter((p) => p !== first)] : there
}

/** Which of them 'more' is about. */
export const moreOf = (sent: FreeLimits, from?: string): More =>
  from === 'exercises' && sent.exercises != null ? 'exercises' : from === 'scans' && sent.scans_a_day != null ? 'scans'
    : sent.programs != null ? 'programs' : sent.exercises != null ? 'exercises' : 'scans'

/** What a part has without Pro, for its line in the list. */
export function freeOf(t: Translate, part: Part, sent: FreeLimits): string {
  const map = mapLimit(sent)
  switch (part) {
    case 'week': return t('pro.list.free', { what: t('pro.list.weeks', { count: sent.changed_weeks ?? 0 }) })
    case 'weights': return t('pro.list.free', { what: t('pro.list.suggestions', { count: sent.suggestions ?? 0 }) })
    case 'charts': return t('pro.list.free', { what: t('pro.list.months', { count: sent.chart_months ?? 0 }) })
    case 'muscles': return t('pro.list.free', { what: map ? t(`pro.list.map.${map}`) : '' })
    case 'goals': return t('pro.list.free', { what: t('pro.list.goalWeek') })
    case 'more': return t('pro.list.free', {
      what: [
        sent.programs != null && t('pro.list.programs', { count: sent.programs }),
        sent.exercises != null && t('pro.list.exercises', { count: sent.exercises }),
        sent.scans_a_day != null && t('pro.list.scans', { count: sent.scans_a_day }),
      ].filter(Boolean).join(', '),
    })
  }
}

export interface Row { key: 'week' | 'weights' | 'charts' | 'muscles' | 'goals' | 'programs' | 'exercises' | 'scans'; free: string; pro: string }

/** Free next to Pro, a row for each limit. */
export function rowsOf(t: Translate, sent: FreeLimits): Row[] {
  const map = mapLimit(sent)
  const [always, all, noLimit] = [t('pro.always'), t('pro.all'), t('pro.noLimit')]
  return [
    fit && sent.changed_weeks != null && { key: 'week' as const, free: t('pro.cell.first', { count: sent.changed_weeks }), pro: always },
    sent.suggestions != null && { key: 'weights' as const, free: t('pro.cell.first', { count: sent.suggestions }), pro: always },
    sent.chart_months != null && { key: 'charts' as const, free: t('pro.cell.months', { count: sent.chart_months }), pro: all },
    map && { key: 'muscles' as const, free: t(`pro.cell.map.${map}`), pro: all },
    goals && { key: 'goals' as const, free: t('pro.oneWeek'), pro: always },
    sent.programs != null && { key: 'programs' as const, free: String(sent.programs), pro: noLimit },
    sent.exercises != null && { key: 'exercises' as const, free: String(sent.exercises), pro: noLimit },
    sent.scans_a_day != null && { key: 'scans' as const, free: t('pro.cell.scans', { count: sent.scans_a_day }), pro: noLimit },
  ].filter((row): row is Row => !!row)
}
