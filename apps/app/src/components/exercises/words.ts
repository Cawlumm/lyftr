import { daysBetween, exerciseFilterGroups, formatDay, formatDayInYear, i18n, todayStr, useTranslation, type FilterGroup } from '@lyftr/shared'

import type { Say } from '../progress/words'

type TFunction = ReturnType<typeof useTranslation>['t']

/** A past day as a row names it: today, yesterday, the weekday within the week, else the date.
 *  `inSentence` for the middle of a line, where today and yesterday take no capital. */
export function pastDay(day: string, t: TFunction, inSentence = false): string {
  const ago = daysBetween(day, todayStr())
  // The typed `t` over this many keys is past what TypeScript will instantiate.
  const say = t as unknown as Say
  if (ago === 0 || ago === 1) {
    const word = say(ago ? 'common.day.yesterday' : 'common.day.today')
    return inSentence ? word.toLocaleLowerCase(i18n.language) : word
  }
  return ago > 1 && ago < 7 ? formatDay(day, 'weekdayLong') : formatDayInYear(day)
}

// The muscles under one chip. Every muscle the filter offers is in exactly one (parts.test.ts).
export const BODY_PARTS = [
  { value: 'chest', labelKey: 'exercises.part.chest', muscles: ['chest'] },
  { value: 'back', labelKey: 'exercises.part.back', muscles: ['lats', 'middle-back', 'lower-back', 'traps'] },
  { value: 'shoulders', labelKey: 'exercises.part.shoulders', muscles: ['shoulders', 'neck'] },
  { value: 'arms', labelKey: 'exercises.part.arms', muscles: ['biceps', 'triceps', 'forearms'] },
  { value: 'legs', labelKey: 'exercises.part.legs', muscles: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'] },
  { value: 'core', labelKey: 'exercises.part.core', muscles: ['abdominals'] },
] as const

export type BodyPart = (typeof BODY_PARTS)[number]

/** A part as the `muscle` filter holds it: the list the server takes. */
export const partFilter = (part: BodyPart) => part.muscles.join(',')
/** The part a filter value stands for or belongs to. */
export const partOf = (muscle: string | null | undefined) =>
  muscle ? BODY_PARTS.find((p) => partFilter(p) === muscle || (p.muscles as readonly string[]).includes(muscle)) : undefined
/** A server without the list takes only the parts that are one muscle. */
export const offeredParts = (lists: boolean) => BODY_PARTS.filter((p) => lists || p.muscles.length === 1)

/** The list's filter groups: the shared ones, where a muscle may also be a whole body part. */
export function browseGroups(opts: { includeMine?: boolean } = {}): FilterGroup[] {
  return exerciseFilterGroups(opts).map((g) => (g.key === 'muscle'
    ? { ...g, options: [...g.options, ...BODY_PARTS.filter((p) => p.muscles.length > 1).map((p) => ({ value: partFilter(p), label: i18n.t(p.labelKey) }))] }
    : g))
}
