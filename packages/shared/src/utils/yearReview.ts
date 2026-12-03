export type VolumeObject = 'car' | 'bus' | 'whale' | 'jet'
export type TimeOfDay = 'morning' | 'midday' | 'evening' | 'night'

// Smallest to largest, in lbs: a car, a school bus, a blue whale, an empty jumbo jet.
const LADDER: ReadonlyArray<{ key: VolumeObject; lbs: number }> = [
  { key: 'car', lbs: 4000 },
  { key: 'bus', lbs: 25000 },
  { key: 'whale', lbs: 330000 },
  { key: 'jet', lbs: 400000 },
]

// Which year's recap to offer on `today` (YYYY-MM-DD, the user's own day from todayStr()).
// Dec and Jan promote it on the dashboard; the rest of the year it is only in Settings.
export function recapYearFor(today: string): { year: number; showBanner: boolean } {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  if (month === 12) return { year, showBanner: true }
  if (month === 1) return { year: year - 1, showBanner: true }
  return { year: year - 1, showBanner: false }
}

// The largest object the total outweighs at least once; null under one car.
export function volumeComparison(volumeLbs: number): { key: VolumeObject; count: number } | null {
  for (let i = LADDER.length - 1; i >= 0; i--) {
    const { key, lbs } = LADDER[i]
    if (volumeLbs >= lbs) return { key, count: Math.max(1, Math.round(volumeLbs / lbs)) }
  }
  return null
}

const BUCKETS: ReadonlyArray<{ key: TimeOfDay; from: number; to: number }> = [
  { key: 'morning', from: 5, to: 11 },
  { key: 'midday', from: 12, to: 15 },
  { key: 'evening', from: 16, to: 21 },
]

export const bucketForHour = (hour: number): TimeOfDay =>
  BUCKETS.find((b) => hour >= b.from && hour <= b.to)?.key ?? 'night'

// Index of the largest value, the earliest on a tie; -1 when everything is zero.
const peakIndex = (values: number[]): number => {
  let best = -1
  let max = 0
  values.forEach((v, i) => {
    if (v > max) {
      max = v
      best = i
    }
  })
  return best
}

// The bucket holding the most workouts (24 local start-hour counts); null with none.
export function timeOfDay(hours: number[]): TimeOfDay | null {
  const totals: Record<TimeOfDay, number> = { morning: 0, midday: 0, evening: 0, night: 0 }
  ;(hours ?? []).forEach((n, h) => {
    totals[bucketForHour(h)] += n
  })
  const order: TimeOfDay[] = ['morning', 'midday', 'evening', 'night']
  const i = peakIndex(order.map((k) => totals[k]))
  return i < 0 ? null : order[i]
}

// 0-based month with the most workouts (ties: earliest); null with none.
export function busiestMonth(months: Array<{ workouts: number }>): number | null {
  const i = peakIndex((months ?? []).map((m) => m.workouts))
  return i < 0 ? null : i
}

// 0-based weekday, Monday first, with the most workouts (ties: earliest); null with none.
export function favouriteWeekday(weekdays: number[]): number | null {
  const i = peakIndex(weekdays ?? [])
  return i < 0 ? null : i
}

// The name a recap greets: the first word of the display name, cut to fit a headline. A
// 60-character name in one word would otherwise run off the card and off the share image.
const NAME_MAX = 12
export function recapName(displayName: string | null | undefined): string | null {
  const first = (displayName ?? '').trim().split(/\s+/)[0] ?? ''
  if (!first) return null
  return [...first].length > NAME_MAX ? `${[...first].slice(0, NAME_MAX - 1).join('')}…` : first
}

// A year with no weighted working set (bodyweight only) has nothing to weigh: the recap
// counts reps instead of showing "0 lb" over an empty chart.
export const countsReps = (review: { volume_lbs: number; reps: number }): boolean =>
  !(review.volume_lbs > 0) && review.reps > 0

// The busiest single start hour INSIDE the busiest time-of-day bucket, so "Evening lifter"
// is never followed by "around 10:00 PM". Null with no workouts.
export function usualHour(hours: number[]): number | null {
  const bucket = timeOfDay(hours)
  if (!bucket) return null
  let best: number | null = null
  ;(hours ?? []).forEach((n, h) => {
    if (bucketForHour(h) === bucket && n > 0 && (best === null || n > hours[best])) best = h
  })
  return best
}
