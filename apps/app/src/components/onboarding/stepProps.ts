// What every step hands the scaffold besides its own question: where it is in the flow, the
// moves, and the state of the save that Continue/Skip started.
export interface StepFrame {
  step: number
  total: number
  onBack?: () => void
  onSkip?: () => void
  onContinue: () => void
  busy: boolean
  error: string | null
  onRetry: () => void
}
