import type { ComponentType } from 'react'

/** A page shown after the finish page of the first workout. It always has a way on: `onDone`. */
export interface AfterFirstWorkoutStep {
  key: string
  Page: ComponentType<{ onDone: () => void }>
}

// In order, one after the other, once Done is pressed; then Home.
export const AFTER_FIRST_WORKOUT: readonly AfterFirstWorkoutStep[] = []
