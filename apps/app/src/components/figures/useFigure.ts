import { useState } from 'react'
import type { Exercise } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { MOTION_SKY } from '../ui/objects/hues'
import type { Trained } from './bodyMuscles'
import type { FigureName } from './figureFor'
import { useKit } from './useKit'

export type Shown = Pick<Exercise, 'uid' | 'is_custom'> & Trained & Partial<Pick<Exercise, 'equipment' | 'tracking_type'>>

/** The drawn picture of a catalogue exercise: its figure, else the body with its muscles. A person's
 *  own exercise has neither, so its photo stays. */
export function useFigure(exercise: Shown | null | undefined) {
  const [failed, setFailed] = useState<FigureName>()
  const { kit, waiting } = useKit()
  const listed = !!exercise && !exercise.is_custom
  const name = kit?.figureFor(exercise)
  const figure = name === failed ? undefined : name
  return {
    figure,
    onFigureError: () => setFailed(name),
    // Not known yet which it has: nothing is asked for meanwhile.
    figureWaits: waiting && listed,
    body: !figure && listed && !!kit?.bodyMuscles(exercise),
  }
}

/** The ground a figure stands on where it has a box of its own. */
export const useFigureGround = () => MOTION_SKY[useTheme().isDark ? 'dark' : 'light'].sky[1]
