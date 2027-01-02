import { View } from 'react-native'
import { lbsToDisplay, plateLoad, platesFor, type LiftPicture, type Exercise, type UserSettings } from '@lyftr/shared'
import { FigureStill } from '../figures/ExerciseFigure'
import { useFigure } from '../figures/useFigure'
import { Shapes } from '../progress/Shapes'
import { barPlates, barScale, barShapes, pictureShapes, ROW, sized, stillShapes, type Shape } from '../progress/liftLayout'

export const THING = { w: 136, h: 62 } as const
// A figure is square, and as tall as its row.
const ROW_FIGURE = 68
const BAR_SIZE = { box: THING.h, line: THING.h / 2, z: 0.37 }
// The rack's own dumbbells, smaller.
const SMALL = THING.h / ROW.tall.box
// The most the dumbbells' and the pictures' files can be blown up before they run out of dots.
const SHARPEST = 1.4
const SHARPEST_PICTURE = 2.5
// Tall poses, small in a wide box: in a row they are given more height.
const TALL: readonly LiftPicture[] = ['doll-dip', 'doll-squat', 'doll-hang']
const TALLER = 1.25

export const thingHeight = (picture: LiftPicture, scale: number, row: boolean) =>
  THING.h * scale * (row && TALL.includes(picture) ? TALLER : 1)

/** A lift as the thing it is done with, loaded as planned: decoration, the line beside it says it. */
export function LiftThing({ exercise, picture, lbs, unit, settings, heaviest, scale = 1, start = false, row = start }: {
  /** In a plan's row: a catalogue exercise with a figure shows that, still. */
  exercise?: Pick<Exercise, 'uid' | 'is_custom'>
  picture: LiftPicture
  /** How many times THING's size it is drawn. */
  scale?: number
  /** Drawn from the left edge of its room, for a column of them on a page's margin. */
  start?: boolean
  /** One line of a list, whose height is its own. */
  row?: boolean
  /** The planned weight in stored pounds; 0 when none is known. */
  lbs: number
  unit: 'lbs' | 'kg' | ''
  settings: UserSettings
  /** The heaviest ever used there, which a stack is measured against. */
  heaviest: number
}) {
  const { figure, onFigureError } = useFigure(exercise)
  const width = THING.w * scale
  const height = thingHeight(picture, scale, row)
  const shapes = (): Shape[] => {
    if (picture === 'bar') {
      // A plate size is only known with the unit: until then the bar is bare.
      const plates = unit && lbs ? barPlates(plateLoad(lbsToDisplay(lbs, unit), platesFor(unit, settings)).side, unit) : []
      return sized(barShapes(plates, THING.w, BAR_SIZE.line, barScale([plates], THING.w, BAR_SIZE)), scale)
    }
    let drawn: Shape[]
    // Past the sharpest size the picture stays that big, in the middle of its room.
    if (picture === 'dumbbells') {
      const k = Math.min(SMALL * scale, Math.max(SMALL, SHARPEST))
      drawn = sized(stillShapes({ picture, lbs, one: true }, THING.w / SMALL, ROW.tall), k, (width - (THING.w / SMALL) * k) / 2, (height - ROW.tall.box * k) / 2)
    } else {
      const k = Math.min(height / THING.h, SHARPEST_PICTURE)
      drawn = sized(pictureShapes(picture, { weight: lbs, heaviest }, width / k), k, 0, (height - THING.h * k) / 2)
    }
    const left = start ? Math.min(...drawn.map((s) => s.x)) : 0
    return left > 0 ? drawn.map((s) => ({ ...s, x: s.x - left })) : drawn
  }
  if (figure) {
    return (
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="items-center" style={{ width, pointerEvents: 'none' }}>
        <FigureStill name={figure} size={ROW_FIGURE} onError={onFigureError} />
      </View>
    )
  }
  return (
    <View
      testID={`lift-${picture}`}
      aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width, height, overflow: 'hidden', pointerEvents: 'none' }}
    >
      <Shapes shapes={shapes()} />
    </View>
  )
}
