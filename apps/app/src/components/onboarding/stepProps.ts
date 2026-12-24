// What every step hands the scaffold besides its own question: where it is in the flow, the
// moves, and an answer that could not be saved. Nothing here waits: saving happens behind the steps.
export interface StepFrame {
  /** Not said where the screen is no step of the count (the phone's building and plan). */
  step?: number
  total: number
  onBack?: () => void
  onSkip?: () => void
  onContinue: () => void
  error: string | null
  onRetry: () => void
}
