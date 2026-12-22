import { Image, View } from 'react-native'
import { lbsToDisplay, liftKindOf, plateLoad, platesFor, type UserSettings } from '@lyftr/shared'
import type { ObjectKey } from '../ui/objects'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { Shapes } from '../progress/Shapes'
import { barPlates, barScale, barShapes, ROW, stackUp, stillShapes } from '../progress/liftLayout'
import { useTheme } from '../../theme/useTheme'

export const THING = { w: 136, h: 62 } as const
const BAR_SIZE = { box: THING.h, line: THING.h / 2, z: 0.37 }
// The rack's own pictures, smaller.
const SMALL = THING.h / ROW.tall.box

// The felt object for gear that is none of the four things loaded here.
const objectOf = (equipment: string): ObjectKey => {
  const e = equipment.trim().toLowerCase()
  return e.startsWith('kettlebell') ? 'kettlebell' : e === 'bands' || e === 'medicine-ball' || e === 'exercise-ball' ? e : 'gym-bag'
}

/** A lift as the thing it is done with, loaded as planned: decoration, the line beside it says it. */
export function LiftThing({ equipment, lbs, reps, unit, settings, heaviest }: {
  equipment: string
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
  // A plate size is only known with the unit: until then the bar is bare.
  const plates = kind === 'bar' && unit && lbs ? barPlates(plateLoad(lbsToDisplay(lbs, unit), platesFor(unit, settings)).side, unit) : []
  return (
    <View
      aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: THING.w, height: THING.h, overflow: 'hidden', pointerEvents: 'none' }}
    >
      {kind === 'bar' ? (
        <Shapes shapes={barShapes(plates, THING.w, BAR_SIZE.line, barScale([plates], THING.w, BAR_SIZE))} />
      ) : kind === 'other' ? (
        <Image source={OBJECT_IMAGES[objectOf(equipment)]} style={{ width: THING.w, height: THING.h }} resizeMode="contain" />
      ) : (
        <View style={{ width: THING.w / SMALL, height: ROW.tall.box, transform: [{ scale: SMALL }], transformOrigin: 'top left' }}>
          <Shapes shapes={stillShapes({ kind, lbs, count: kind === 'beads' ? reps : stackUp(lbs, heaviest || lbs), one: true }, THING.w / SMALL, ROW.tall, isDark)} />
        </View>
      )}
    </View>
  )
}
