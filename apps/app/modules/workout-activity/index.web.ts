import type { WorkoutActivityNative } from './types'

export type { WorkoutActivityNative }

// A browser has no Live Activity; the stub keeps Expo's native loader out of the web export.
export const WorkoutActivity: WorkoutActivityNative | null = null
