// What every step hands the scaffold besides its own question: where it is in the flow, the
// moves, and an answer that could not be saved. Nothing here waits: saving happens behind the steps.
export interface StepFrame {
  step: number
  total: number
  onBack?: () => void
  onSkip?: () => void
  onContinue: () => void
  error: string | null
  onRetry: () => void
}
