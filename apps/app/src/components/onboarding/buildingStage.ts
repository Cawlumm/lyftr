export type BuildPhase = 'split' | 'match' | 'save' | 'done'

export interface Plates {
  large: boolean
  small: boolean
}

// Which plates are on the bar for a step of the build. Derived from the request's phase, never
// from a clock: the lines and the bar cannot disagree.
export function stageToPlates(phase: BuildPhase): Plates {
  return { large: phase !== 'split', small: phase === 'save' || phase === 'done' }
}

const RANK: Record<BuildPhase, number> = { split: 0, match: 1, save: 2, done: 3 }

// A retry restarts the lines at 'split'; the plates already on the bar stay on.
export function furthestPhase(a: BuildPhase, b: BuildPhase): BuildPhase {
  return RANK[b] > RANK[a] ? b : a
}
