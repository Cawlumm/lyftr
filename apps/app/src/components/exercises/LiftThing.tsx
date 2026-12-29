import { memo, useState } from 'react'
import { View } from 'react-native'
import { bestPicture, lbsToDisplay, plateLoad, type ExerciseBests, type LiftSet, type PictureExercise, type PlateSet, type UserSettings } from '@lyftr/shared'
import { barPlates, barScale, barShapes, ROW, stillShapes, type Shape } from '../progress/liftLayout'
import { Shapes } from '../progress/Shapes'
import { LiftThing as Planned, THING, thingHeight } from '../train/LiftThing'

// A lift as the thing it is done with, loaded: the best set really lifted, drawn with Progress's own
// art and layout. Small in the list, full width on the exercise's page. Never read aloud: the
// numbers beside it say all of it.

export interface Lift {
  best: LiftSet
  of: PictureExercise & Pick<ExerciseBests, 'bodyweight' | 'heaviest'>
}

export interface Plates { unit: 'lbs' | 'kg' | ''; set: PlateSet; settings: UserSettings }

/** The plates on one side for this lift, or none: not a bar, or the unit is not known. */
export function sidePlates({ best, of }: Lift, { unit, set }: Plates): number[] {
  if (!unit || bestPicture(of) !== 'bar') return []
  return plateLoad(lbsToDisplay(best.weight, unit), set).side
}

// A bar with no plates is one flat line, which reads as a picture that did not load.
const bare = (lift: Lift, plates: Plates): boolean => bestPicture(lift.of) === 'bar' && !sidePlates(lift, plates).length

/** What is drawn for a lift in a box `width` wide; null when a drawing would claim too much. */
export function liftShapes(lift: Lift, plates: Plates, width: number): Shape[] | null {
  const picture = bestPicture(lift.of)
  if (!picture || bare(lift, plates)) return null
  if (picture === 'bar') {
    const on = barPlates(sidePlates(lift, plates), plates.unit || 'lbs')
    return barShapes(on, width, ROW.tall.line, barScale([on], width, ROW.tall))
  }
  return stillShapes({ picture, lbs: lift.best.weight, heaviest: lift.of.heaviest }, width, ROW.tall)
}

// A row's thing is the plan's own (train/LiftThing), a little smaller.
export const THING_WIDTH = 104
const SMALL = THING_WIDTH / THING.w
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

export const LiftThing = memo(function LiftThing({ lift, plates }: { lift: Lift; plates: Plates }) {
  const picture = bestPicture(lift.of)
  if (!picture || bare(lift, plates)) return null
  return (
    <View {...HIDDEN} testID="lift-thing" pointerEvents="none" style={{ width: THING_WIDTH, height: thingHeight(picture, SMALL, true) }}>
      <Planned row scale={SMALL} picture={picture} lbs={lift.best.weight} unit={plates.unit} settings={plates.settings} heaviest={lift.of.heaviest} />
    </View>
  )
})

/** The same, as wide as the page. */
export function LiftStage({ lift, plates }: { lift: Lift; plates: Plates }) {
  const [width, setWidth] = useState(0)
  const shapes = width ? liftShapes(lift, plates, width) : null
  if (!bestPicture(lift.of) || bare(lift, plates)) return null
  return (
    <View {...HIDDEN} testID="lift-stage" pointerEvents="none" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: ROW.tall.box, overflow: 'hidden' }}>
      {shapes ? <Shapes shapes={shapes} /> : null}
    </View>
  )
}
