import { formatDay, formatNumber, i18n, otherYear } from '@lyftr/shared'

/** From one day to another in words: "December 15 to 21", "November 29 to December 5". */
export function dayRange(from: string, to: string): string {
  // A stretch over New Year has two years, and each end says its own.
  const across = to.slice(0, 4) !== from.slice(0, 4)
  const number = (day: string) => formatNumber(Number(day.slice(8)), { decimals: 0 })
  const range = to.slice(0, 7) === from.slice(0, 7)
    ? i18n.t('history.weekInMonth', { month: formatDay(to, 'monthLong'), from: number(from), to: number(to) })
    : i18n.t('history.week', { from: formatDay(from, across ? 'monthDayYear' : 'monthDayLong'), to: formatDay(to, across ? 'monthDayYear' : 'monthDayLong') })
  return [range, across ? '' : otherYear(from)].filter(Boolean).join(', ')
}
