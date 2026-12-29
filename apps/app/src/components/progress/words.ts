import {
  addDays, compareLifts, displayWeight, formatDate, formatDay, formatNumber, mondayOf, formatSet, RANGE_DAYS, useTranslation, weightShort,
  type LiftSet, type Look, type RackLift, type Range,
} from '@lyftr/shared'

type TFunction = ReturnType<typeof useTranslation>['t']
// The typed `t` over this many keys is past what TypeScript will instantiate.
export type Say = (key: string, opts?: Record<string, unknown>) => string

// The sentences of Progress, Training. Each says only what is true of the numbers under it: up is
// said, down is left to the two numbers one tap apart.

/** A set as it is written: the weight really lifted and the reps, or the reps alone. */
// `named`: where nothing near says the unit, it stands beside the weight.
export function setValue(set: LiftSet, bodyweight: boolean, unit: string, t: TFunction, named = false): string {
  if (!(set.weight > 0)) return formatSet({ reps: set.reps }, { unit, t })
  return `${bodyweight ? '+' : ''}${formatNumber(displayWeight(set.weight, unit))}${named ? ` ${weightShort(unit)}` : ''} × ${set.reps}`
}

/** The same for a screen reader, with the unit. */
export function setSpoken(set: LiftSet, unit: string, t: TFunction): string {
  const reps = formatSet({ reps: set.reps }, { unit, t })
  return set.weight > 0 ? `${formatNumber(displayWeight(set.weight, unit))} ${weightShort(unit)}, ${reps}` : reps
}

const AGO = { m: 'training.ago.m', t: 'training.ago.t', y: 'training.ago.y' } as const
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const NUMBERS = ['training.number.1', 'training.number.2', 'training.number.3', 'training.number.4'] as const
const numberWord = (n: number, say: Say): string => say(NUMBERS[n - 1] ?? NUMBERS[0])

const asDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 12)

export function sentence(lifts: RackLift[], look: Look, range: Range, hasBack: boolean, today: string, t: TFunction, history: { first: string; last: string } = { first: today, last: today }): { title: string; sub: string } {
  const say = t as unknown as Say
  if (look !== 'now') {
    const then = addDays(today, -RANGE_DAYS[look])
    return {
      title: say(AGO[look]),
      sub: look === 'y' ? formatDate(asDate(then), 'monthYearLong') : say('training.ago.weekOf', { day: formatDay(mondayOf(then), 'monthDayLong') }),
    }
  }
  // The bars show the last four weeks: with nothing in them, say that and when the last one was.
  if (history.last < addDays(today, 1 - RANGE_DAYS.m)) {
    return { title: say('training.say.quiet'), sub: say('training.say.quietSub', { day: formatDay(history.last, 'monthDayYear') }) }
  }
  // "First" only for someone who began inside those weeks.
  if (!hasBack) {
    return history.first < addDays(today, 1 - RANGE_DAYS.m)
      ? { title: say('training.say.plain'), sub: '' }
      : { title: say('training.say.first'), sub: say('training.say.firstSub') }
  }
  const c = compareLifts(lifts, range)
  if (!c.compared) return { title: say('training.say.plain'), sub: '' }
  const then = addDays(today, -RANGE_DAYS[range])
  const month = formatDay(then, 'monthLong')
  const since = say(then.slice(0, 4) !== today.slice(0, 4) && range === 'y' ? 'training.say.sinceLast' : 'training.say.since', { month })
  const title = c.up && c.up === c.compared
    ? (c.up === 1 ? say('training.say.upOne') : say('training.say.upAll', { number: numberWord(c.up, say) }))
    : c.up ? capital(say('training.say.upSome', { count: c.up, up: numberWord(c.up, say), total: numberWord(c.compared, say) }))
      : say(c.moreReps ? 'training.say.reps' : 'training.say.plain')
  return {
    title,
    sub: c.up && c.moreReps ? say('training.say.moreReps', { count: c.moreReps, number: numberWord(c.moreReps, say), since }) : capital(since),
  }
}
