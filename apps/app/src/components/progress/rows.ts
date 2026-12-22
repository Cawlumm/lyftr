import {
  lbsToDisplay, plateLoad, platesFor, RANGES, shortExerciseName, useTranslation,
  type Look, type RackLift, type Range, type UserSettings,
} from '@lyftr/shared'
import { barPlates, stackUp } from './liftLayout'
import type { RackRow } from './LiftRack'
import { setSpoken, setValue, type Say } from './words'

type TFunction = ReturnType<typeof useTranslation>['t']

// A lift as the row it hangs in on one look: its thing, what is written and what is read out.
export function rackRows(lifts: RackLift[], look: Look, range: Range, unit: 'lbs' | 'kg', settings: UserSettings, t: TFunction): RackRow[] {
  const say = t as unknown as Say
  const plates = platesFor(unit, settings)
  const loadOf = (lbs: number | undefined) => (lbs ? barPlates(plateLoad(lbsToDisplay(lbs, unit), plates).side, unit) : [])
  return lifts.map((lift) => {
    const set = lift.looks[look]
    const body = lift.kind === 'beads'
    const value = set ? setValue(set, body, unit, t) : '–'
    const label = set ? say('training.lifts.label', { name: lift.name, set: setSpoken(set, unit, t) }) : say('training.lifts.none', { name: lift.name })
    let draw: RackRow['draw']
    if (lift.kind === 'bar') {
      draw = { kind: 'bar', on: loadOf(set?.weight), all: (['now', ...RANGES] as Look[]).map((l) => loadOf(lift.looks[l]?.weight)) }
    } else if (!set) {
      // Nothing was done then: the rod alone.
      draw = { kind: 'beads', lbs: 0, count: 0 }
    } else if (lift.kind === 'beads') {
      const then = lift.looks[range]
      draw = { kind: 'beads', lbs: set.weight, count: set.reps, fresh: look === 'now' && then ? then.reps : set.reps }
    } else {
      draw = { kind: lift.kind, lbs: set.weight, count: lift.kind === 'stack' ? stackUp(set.weight, lift.heaviest) : 0 }
    }
    return { key: lift.exerciseId, name: shortExerciseName(lift.name), value, label, draw }
  })
}
