// What the Pro page shows of Pro, one feature after the other: which there are, which is up, and what
// moves it on.
import { useEffect, useState } from 'react'
import type { FreeLimits } from '@lyftr/shared'
import { useInFront } from '../../lib/useInFront'
import { useMotion } from '../../lib/useMotion'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { moreOf, partsOf, type More, type Part } from './parts'

export type Scene = Part

export interface Scenes {
  list: Scene[]
  at: number
  /** What the picture of 'more' is about. */
  more: More
  /** Seen by the person now: nothing plays otherwise. */
  live: boolean
  /** By a tap on a dot or a swipe: from then on it stays where it is put. */
  pick: (at: number) => void
}

/** `paused`: something else is over the page. */
export function useScenes({ from, sent, paused }: { from?: string; sent: FreeLimits; paused: boolean }): Scenes {
  const { reduced } = useMotion()
  const live = useInFront() && !paused
  // What brought the person here is the first.
  const list = partsOf(sent, from)
  // By name, so that a limit that is known a moment later moves nothing.
  const [scene, setScene] = useState<Scene | null>(null)
  const [picked, setPicked] = useState(false)
  const at = scene ? Math.max(0, list.indexOf(scene)) : 0
  const { sceneMs, weekMs } = PRO_MOTION.preview
  const stands = list[at] === 'week' ? weekMs : sceneMs
  const next = list[(at + 1) % list.length]
  const moves = live && !reduced && !picked && list.length > 1
  useEffect(() => {
    if (!moves) return
    const timer = setTimeout(() => setScene(next), stands)
    return () => clearTimeout(timer)
  }, [moves, next, stands])
  return { list, at, live, more: moreOf(sent, from), pick: (to) => { setPicked(true); setScene(list[(to + list.length) % list.length]) } }
}
