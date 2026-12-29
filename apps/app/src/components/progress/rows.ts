import {
  addDays, formatDay, lbsToDisplay, plateLoad, platesFor, RANGE_DAYS, RANGES, shortExerciseName, useTranslation,
  type Look, type RackLift, type Range, type UserSettings,
} from '@lyftr/shared'
import { barPlates } from './liftLayout'
import type { RackRow } from './LiftRack'
import { setSpoken, setValue, type Say } from './words'

type TFunction = ReturnType<typeof useTranslation>['t']

// The reps a body lift gained on the same weight: the number beside it shows only today's.
function gained(lift: RackLift, range: Range, today: string, say: Say): string {
  const now = lift.looks.now
  const then = lift.looks[range]
  if (!lift.bodyweight || !now || !then || Math.abs(now.weight - then.weight) >= 0.05) return ''
  const count = now.reps - then.reps
  if (count <= 0) return ''
  return range === 'y'
    ? say('training.lifts.moreYear', { count })
    : say('training.lifts.more', { count, month: formatDay(addDays(today, -RANGE_DAYS[range]), 'monthLong') })
}

// A lift as the row it hangs in on one look: its thing, what is written and what is read out.
export function rackRows(lifts: RackLift[], look: Look, range: Range, unit: 'lbs' | 'kg', settings: UserSettings, t: TFunction, today: string): RackRow[] {
  const say = t as unknown as Say
  const plates = platesFor(unit, settings)
  const loadOf = (lbs: number | undefined) => (lbs ? barPlates(plateLoad(lbsToDisplay(lbs, unit), plates).side, unit) : [])
  return lifts.map((lift) => {
    const set = lift.looks[look]
    const value = set ? setValue(set, lift.bodyweight, unit, t, true) : '–'
    const more = gained(lift, range, today, say)
    // On a look back the line stays, empty, so the rack does not jump.
    const note = more && (look === 'now' ? more : ' ')
    const said = set ? say('training.lifts.label', { name: lift.name, set: setSpoken(set, unit, t) }) : say('training.lifts.none', { name: lift.name })
    const label = look === 'now' && more ? `${said}, ${more}` : said
    const draw: RackRow['draw'] = lift.picture === 'bar'
      ? { kind: 'bar', on: loadOf(set?.weight), all: (['now', ...RANGES] as Look[]).map((l) => loadOf(lift.looks[l]?.weight)) }
      : { picture: lift.picture, lbs: set?.weight ?? 0, heaviest: lift.heaviest, rod: !set }
    return { key: lift.exerciseId, name: shortExerciseName(lift.name), value, label, ...(note ? { note } : {}), draw }
  })
}
