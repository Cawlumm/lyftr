import type { ComponentType } from 'react'
import { proAfterFirst } from '../components/pro/afterFirst'

/** A page shown after the finish page of the first workout. It always has a way on: `onDone`. */
export interface AfterFirstWorkoutStep {
  key: string
  Page: ComponentType<{ onDone: () => void }>
  /** Asked while the finish page is up. A no, a failure or no answer by Done leaves the page out. */
  due?: () => Promise<boolean>
}

// In order, one after the other, once Done is pressed; then Home. Pro is the last one.
export const AFTER_FIRST_WORKOUT: readonly AfterFirstWorkoutStep[] = [proAfterFirst]
