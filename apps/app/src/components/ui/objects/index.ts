import type { ComponentType } from 'react'
import { Bands } from './Bands'
import { Barbell } from './Barbell'
import { Bench } from './Bench'
import { Bodyweight } from './Bodyweight'
import { Cable } from './Cable'
import { CalendarCheck } from './CalendarCheck'
import { Dumbbell, DumbbellHeavy } from './Dumbbell'
import { EzBar } from './EzBar'
import { ExerciseBall } from './ExerciseBall'
import { FoamRoll } from './FoamRoll'
import { Kettlebell } from './Kettlebell'
import { MedicineBall } from './MedicineBall'
import { Scale } from './Scale'
import { UtilityCase } from './UtilityCase'
import type { ObjectProps } from './art'

// The clay objects, by name. Import this module only from a screen that draws them (the
// onboarding steps), never from the app entry: it carries every object's SVG.
export const OBJECTS = {
  scale: Scale,
  barbell: Barbell,
  bands: Bands,
  'dumbbell-heavy': DumbbellHeavy,
  'calendar-check': CalendarCheck,
  dumbbell: Dumbbell,
  kettlebell: Kettlebell,
  cable: Cable,
  bench: Bench,
  bodyweight: Bodyweight,
  'medicine-ball': MedicineBall,
  'ez-bar': EzBar,
  'exercise-ball': ExerciseBall,
  'foam-roll': FoamRoll,
  other: UtilityCase,
} as const satisfies Record<string, ComponentType<ObjectProps>>

export type ObjectKey = keyof typeof OBJECTS
export type { ObjectProps } from './art'
