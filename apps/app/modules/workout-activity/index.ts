import { requireOptionalNativeModule } from 'expo'
import type { WorkoutActivityNative } from './types'

export type { WorkoutActivityNative }

export const WorkoutActivity = requireOptionalNativeModule<WorkoutActivityNative>('LyftrWorkoutActivity')
