import type { YearReview } from '@lyftr/shared'

// The seven cards, in order. The screen pages through them; the share sheet draws the
// same kind as a 1080x1920 image.
export const CARD_KINDS = ['hello', 'howOften', 'total', 'top', 'records', 'rhythm', 'summary'] as const
export type CardKind = (typeof CARD_KINDS)[number]

export interface ShareCardProps {
  kind: CardKind
  review: YearReview
  // null hides the name; body weight is never drawn.
  name: string | null
  weightUnit: 'lbs' | 'kg'
}

export interface ShareCardSheetProps {
  open: boolean
  onClose: () => void
  kind: CardKind
  review: YearReview
  // The account's display name; the sheet's "Show my name" toggle decides whether it is drawn.
  name: string | null
  weightUnit: 'lbs' | 'kg'
  // iOS shares after the sheet has closed, so a failure there is told by the screen.
  onShareFailed?: (message: string) => void
}
