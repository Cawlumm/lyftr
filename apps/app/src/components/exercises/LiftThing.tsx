import { memo, useState } from 'react'
import { Image, View } from 'react-native'
import { lbsToDisplay, liftKind, plateLoad, type ExerciseBests, type LiftSet, type PlateSet, type UserSettings } from '@lyftr/shared'
import { barPlates, barScale, barShapes, ROW, stackUp, stillShapes, type Shape } from '../progress/liftLayout'
import { Shapes } from '../progress/Shapes'
import { ART } from '../progress/liftArt'
import { LiftThing as Planned, THING } from '../train/LiftThing'
import { useTheme } from '../../theme/useTheme'

// A lift as the thing it is done with, loaded: the best set really lifted, drawn with Progress's own
// art and layout. Small in the list, full width on the exercise's page. Never read aloud: the
// numbers beside it say all of it.

export interface Lift {
  best: LiftSet
  of: Pick<ExerciseBests, 'equipment' | 'bodyweight' | 'heaviest'>
}

export interface Plates { unit: 'lbs' | 'kg' | ''; set: PlateSet; settings: UserSettings }

/** The plates on one side for this lift, or none: not a bar, or the unit is not known. */
export function sidePlates({ best, of }: Lift, { unit, set }: Plates): number[] {
  if (!unit || liftKind(of) !== 'bar') return []
  return plateLoad(lbsToDisplay(best.weight, unit), set).side
}

/** What is drawn for a lift in a box `width` wide; null when a drawing would claim too much. */
export function liftShapes(lift: Lift, plates: Plates, width: number, dark: boolean): Shape[] | null {
  const kind = liftKind(lift.of)
  if (!kind) return null
  if (kind === 'bar') {
    const on = barPlates(sidePlates(lift, plates), plates.unit || 'lbs')
    return barShapes(on, width, ROW.tall.line, barScale([on], width, ROW.tall))
  }
  const { weight, reps } = lift.best
  return stillShapes({ kind, lbs: weight, count: kind === 'beads' ? reps : stackUp(weight, lift.of.heaviest) }, width, ROW.tall, dark)
}

// A row's thing is the plan's own (train/LiftThing), a little smaller.
export const THING_WIDTH = 104
const SMALL = THING_WIDTH / THING.w
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

export const LiftThing = memo(function LiftThing({ lift, plates }: { lift: Lift; plates: Plates }) {
  const kind = liftKind(lift.of)
  if (!kind) return null
  if (kind === 'beads') return <Beads reps={lift.best.reps} />
  return (
    <View {...HIDDEN} testID="lift-thing" pointerEvents="none" style={{ width: THING_WIDTH, height: THING.h * SMALL }}>
      <View style={{ width: THING.w, height: THING.h, transform: [{ scale: SMALL }], transformOrigin: 'top left' }}>
        <Planned equipment={lift.of.equipment} lbs={lift.best.weight} reps={lift.best.reps} unit={plates.unit} settings={plates.settings} heaviest={lift.of.heaviest} />
      </View>
    </View>
  )
})

// Beads scaled down with the rest would be specks, so a row draws its own at their own size.
const MOST_BEADS = 14
function Beads({ reps }: { reps: number }) {
  const n = Math.min(reps, MOST_BEADS)
  const size = Math.min(11, THING_WIDTH / Math.max(1, n))
  return (
    <View {...HIDDEN} testID="lift-thing" pointerEvents="none" className="flex-row items-center justify-center" style={{ width: THING_WIDTH }}>
      {Array.from({ length: n }, (_, i) => <Image key={i} source={ART.bead} style={{ width: size, height: size }} />)}
    </View>
  )
}

/** The same, as wide as the page. */
export function LiftStage({ lift, plates }: { lift: Lift; plates: Plates }) {
  const { isDark } = useTheme()
  const [width, setWidth] = useState(0)
  const shapes = width ? liftShapes(lift, plates, width, isDark) : null
  if (!liftKind(lift.of)) return null
  return (
    <View {...HIDDEN} testID="lift-stage" pointerEvents="none" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: ROW.tall.box, overflow: 'hidden' }}>
      {shapes ? <Shapes shapes={shapes} /> : null}
    </View>
  )
}
