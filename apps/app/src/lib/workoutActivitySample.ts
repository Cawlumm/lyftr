import { WorkoutActivity } from '../../modules/workout-activity'

// Proof builds only (.github/workflows/ios-sim.yml sets the flag): shows one Live Activity at
// launch so the simulator job has something to photograph. Never set in a build people install.
export function startActivitySample(): void {
  if (process.env.EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE !== '1') return
  WorkoutActivity?.start('sample', 'Bench press', '80 kg x 8', 'Set 2 of 4', Date.now() + 5 * 60_000).catch(() => {})
}
