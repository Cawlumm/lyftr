import { Image, View } from 'react-native'
import { lbsToDisplay, liftKindOf, plateLoad, platesFor, type TrackingType, type UserSettings } from '@lyftr/shared'
import { timedObject, type ObjectKey } from '../ui/objects'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { Shapes } from '../progress/Shapes'
import { barPlates, barScale, barShapes, ROW, stackUp, stillShapes, type Shape } from '../progress/liftLayout'
import { useTheme } from '../../theme/useTheme'

export const THING = { w: 136, h: 62 } as const
const BAR_SIZE = { box: THING.h, line: THING.h / 2, z: 0.37 }
// The rack's own pictures, smaller.
const SMALL = THING.h / ROW.tall.box
// The most the rack's pictures are blown up: past this their files run out of dots.
const SHARPEST = 1.4

// Laid out at the size it is seen at. A transform would blow up a picture already decoded small.
const sized = (shapes: Shape[], k: number, dx = 0, dy = 0): Shape[] =>
  shapes.map((s) => ({ ...s, x: s.x * k + dx, y: s.y * k + dy, w: s.w * k, h: s.h * k, ...('r' in s && s.r ? { r: s.r * k } : null) }))

// The felt object for gear that is none of the four things loaded here.
const objectOf = (equipment: string): ObjectKey => {
  const e = equipment.trim().toLowerCase()
  return e.startsWith('kettlebell') ? 'kettlebell' : e === 'bands' || e === 'medicine-ball' || e === 'exercise-ball' ? e : 'gym-bag'
}

/** A lift as the thing it is done with, loaded as planned: decoration, the line beside it says it. */
export function LiftThing({ equipment, tracking = 'weight_reps', lbs, reps, unit, settings, heaviest, scale = 1, start = false }: {
  equipment: string
  tracking?: TrackingType
  /** How many times THING's size it is drawn. */
  scale?: number
  /** Drawn from the left edge of its room, for a column of them on a page's margin. */
  start?: boolean
  /** The planned weight in stored pounds; 0 when none is known. */
  lbs: number
  reps: number
  unit: 'lbs' | 'kg' | ''
  settings: UserSettings
  /** The heaviest ever used there, which a stack is measured against. */
  heaviest: number
}) {
  const { isDark } = useTheme()
  const kind = liftKindOf(equipment)
  const timed = timedObject(tracking, kind === 'beads')
  const width = THING.w * scale
  const height = THING.h * scale
  // A plate size is only known with the unit: until then the bar is bare.
  const plates = kind === 'bar' && unit && lbs ? barPlates(plateLoad(lbsToDisplay(lbs, unit), platesFor(unit, settings)).side, unit) : []
  const shapes = (): Shape[] => {
    if (kind === 'bar') return sized(barShapes(plates, THING.w, BAR_SIZE.line, barScale([plates], THING.w, BAR_SIZE)), scale)
    // Sets of different reps give no one count of beads, and a bar with none reads as an empty barbell.
    if (kind === 'other' || (kind === 'beads' && !reps)) return []
    // Past the sharpest size the picture stays that big, in the middle of its room.
    const k = Math.min(SMALL * scale, Math.max(SMALL, SHARPEST))
    const still = { kind, lbs, count: kind === 'beads' ? reps : stackUp(lbs, heaviest || lbs), one: true }
    const drawn = sized(stillShapes(still, THING.w / SMALL, ROW.tall, isDark), k, (width - (THING.w / SMALL) * k) / 2, (height - ROW.tall.box * k) / 2)
    const left = start && drawn.length ? Math.min(...drawn.map((s) => s.x)) : 0
    return left ? drawn.map((s) => ({ ...s, x: s.x - left })) : drawn
  }
  return (
    <View
      aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width, height, overflow: 'hidden', pointerEvents: 'none' }}
    >
      {timed || kind === 'other' ? (
        <Image testID={`lift-object-${timed ?? objectOf(equipment)}`} source={OBJECT_IMAGES[timed ?? objectOf(equipment)]} style={{ width: start ? height : width, height }} resizeMode="contain" />
      ) : (
        <Shapes shapes={shapes()} />
      )}
    </View>
  )
}
