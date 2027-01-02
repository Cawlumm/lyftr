// Which walk the climb is to play now, and the record that keeps it to once. It is written as the
// walk starts, so leaving halfway, opening again or a sync never plays it twice.
import { useCallback, useEffect, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'
import type { Pictures } from './climbArt'
import { keep, useGoalStore } from './store'
import { planWalk, type Shown, type Walk } from './walk'

export interface Played {
  /** null: nothing to play, the climb stands as it is. */
  play: { walk: Walk; id: number; to: number } | null
  /** Where he is drawn: under another screen, still where it was last seen. */
  step: number
  fill: number
}

export function useWalk(goal: Goal, step: number, fill: number, pictures: Pictures = 'ready'): Played {
  const [focused, setFocused] = useState(true)
  useFocusEffect(useCallback(() => {
    setFocused(true)
    return () => setFocused(false)
  }, []))
  const key = `${goal}:${step}:${fill}`
  const [state, setState] = useState<{ key: string; goal: Goal; play: Played['play'] }>({ key: '', goal, play: null })
  const last: Shown | undefined = useGoalStore((s) => s.walked[goal])
  let now = state
  if (focused && state.key !== key) {
    const walk = planWalk(last, { step, fill })
    // A walk under way runs on when only the fill has moved on since.
    const running = state.goal === goal && state.play?.to === step ? state.play : null
    now = { key, goal, play: walk?.kind === 'walk' || (walk && !running) ? { walk, to: step, id: (state.play?.id ?? 0) + 1 } : running }
    setState(now)
  }
  // A walk that is due waits for its pictures before it counts as shown.
  const due = !!planWalk(last, { step, fill })
  useEffect(() => {
    if (!focused || (due && pictures !== 'ready')) return
    const { walked } = useGoalStore.getState()
    if (walked[goal]?.step !== step || walked[goal]?.fill !== fill) keep({ walked: { ...walked, [goal]: { step, fill } } })
  }, [focused, goal, step, fill, due, pictures])
  const covered = !focused && last && last.step > 0
  if (covered) return { play: null, step: last.step, fill: last.fill }
  return { play: due && pictures === 'late' ? null : now.play, step, fill }
}
