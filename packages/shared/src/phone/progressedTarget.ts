// The upward-only progression rule for one set, as backend/stores/program.go has it. The answers
// both must give are in cases/progressedTarget.json: change a rule there first.

import './marker'

export interface Target {
  weight: number
  reps: number
}

// Absorbs float drift from unit conversion, so an unchanged weight still counts as the same.
const EPS = 1e-6

export function progressedTarget(current: Target, logged: Target): Target & { improved: boolean } {
  if (logged.weight > current.weight + EPS) return { weight: logged.weight, reps: logged.reps, improved: true }
  if (logged.weight >= current.weight - EPS && logged.reps > current.reps) {
    return { weight: current.weight, reps: logged.reps, improved: true }
  }
  return { weight: current.weight, reps: current.reps, improved: false }
}
