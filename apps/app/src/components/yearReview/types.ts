import type { YearReview } from '@lyftr/shared'

// The seven pages, in order.
export const CARD_KINDS = ['hello', 'howOften', 'total', 'top', 'records', 'rhythm', 'summary'] as const
export type CardKind = (typeof CARD_KINDS)[number]

export interface ShareCardSheetProps {
  open: boolean
  onClose: () => void
  review: YearReview
  // The account's display name; the sheet's "Show my name" toggle decides whether it is drawn.
  name: string | null
  weightUnit: 'lbs' | 'kg'
  // iOS shares after the sheet has closed, so a failure there is told by the screen.
  onShareFailed?: (message: string) => void
}
