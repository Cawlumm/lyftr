// A drawn movement as it is played on one screen: the way from his pose there to the pose the movement
// starts in, the movement, and the way back. Where there is no way, there is no drawn movement: a
// picture of another pose is never put up out of nowhere.
import type { Cut, Frames } from './art'

/** A movement that does not say: it starts and ends standing. */
const STAND = 'stand'
export const fromOf = (f: Frames) => f.from ?? STAND
export const toOf = (f: Frames) => f.to ?? STAND

export interface Track {
  /** Which pictures, so the same ones are not loaded twice. */
  key: string
  files: number[]
  /** Which movement and frame each picture is. */
  shots: { name: string; i: number }[]
  ms: number[]
  lift: number[]
  cuts: Cut[]
  /** For each picture, the first one that is the very same: a joke holds and repeats, and is put up once. */
  same: number[]
  /** A joke carries its own pictures; the lift is the art's and not the jump's curve. */
  joke: boolean
  /** Time before the movement itself, on the way to where it starts. */
  lead: number
  /** When its pictures are off the ground; null when they never are. */
  air: readonly [number, number] | null
}

interface Step { name: string; back: boolean }

/** The turns that lead from one pose to another, either way round; null when none do. */
export function way(from: string, to: string, all: Record<string, Frames>): Step[] | null {
  const turns = Object.entries(all).filter(([, f]) => fromOf(f) !== toOf(f))
  const seen = new Set([from])
  let ends: { at: string; steps: Step[] }[] = [{ at: from, steps: [] }]
  while (ends.length) {
    const found = ends.find((e) => e.at === to)
    if (found) return found.steps
    ends = ends.flatMap((e) => turns.flatMap(([name, f]) => {
      const back = toOf(f) === e.at
      const next = back ? fromOf(f) : fromOf(f) === e.at ? toOf(f) : null
      if (next === null || seen.has(next)) return []
      seen.add(next)
      return [{ at: next, steps: [...e.steps, { name, back }] }]
    }))
  }
  return null
}

/** `names`: the movement wanted, then its stand-ins. */
export function trackFor(names: readonly (string | undefined)[], pose: string, all: Record<string, Frames>): Track | null {
  for (const name of names) {
    const move = name ? all[name] : undefined
    if (!name || !move) continue
    const there = way(pose, fromOf(move), all)
    const home = way(toOf(move), pose, all)
    if (!there || !home) continue
    const track = { key: '', files: [] as number[], shots: [] as Track['shots'], ms: [] as number[], lift: [] as number[], cuts: [] as Cut[], same: [] as number[], joke: !!move.cuts, lead: 0, air: null as Track['air'] }
    const add = ({ name: n, back }: Step) => {
      const f = all[n]
      const order = f.files.map((_, i) => i)
      if (back) order.reverse()
      for (const i of order) {
        track.files.push(f.files[i])
        track.shots.push({ name: n, i })
        track.ms.push(f.ms[i])
        track.lift.push(f.lift?.[i] ?? 0)
        const cut = f.cuts?.[i] ?? f.cut
        track.cuts.push(cut)
        const at = track.same.length
        const first = f.cuts ? track.files.indexOf(f.files[i]) : at
        track.same.push(first < at ? track.same[first] : at)
      }
      track.key += `${n}${back ? '<' : '>'}`
    }
    there.forEach(add)
    track.lead = track.ms.reduce((a, b) => a + b, 0)
    add({ name, back: false })
    home.forEach(add)
    let t = 0
    track.lift.forEach((v, i) => {
      if (v > 0 && !track.joke) track.air = [track.air?.[0] ?? t, t + track.ms[i]]
      t += track.ms[i]
    })
    return track
  }
  return null
}

/** A movement under way is run out this much faster when something else is asked for, and never longer than this. */
export const HURRY = { times: 3, mostMs: 240 } as const
