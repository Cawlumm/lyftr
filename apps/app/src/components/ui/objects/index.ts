import type { ComponentType } from 'react'
import { Bands } from './Bands'
import { Barbell } from './Barbell'
import { Bench } from './Bench'
import { Bodyweight } from './Bodyweight'
import { Cable } from './Cable'
import { CalendarCheck } from './CalendarCheck'
import { Dumbbell, DumbbellHeavy } from './Dumbbell'
import { Kettlebell } from './Kettlebell'
import { Target } from './Target'
import type { ObjectProps } from './art'

// The clay objects, by name. Import this module only from a screen that draws them (the
// onboarding steps), never from the app entry: it carries every object's SVG.
export const OBJECTS = {
  target: Target,
  barbell: Barbell,
  bands: Bands,
  'dumbbell-heavy': DumbbellHeavy,
  'calendar-check': CalendarCheck,
  dumbbell: Dumbbell,
  kettlebell: Kettlebell,
  cable: Cable,
  bench: Bench,
  bodyweight: Bodyweight,
} as const satisfies Record<string, ComponentType<ObjectProps>>

export type ObjectKey = keyof typeof OBJECTS
export type { ObjectProps } from './art'
