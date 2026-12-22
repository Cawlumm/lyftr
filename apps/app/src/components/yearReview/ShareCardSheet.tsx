import { useState } from 'react'
import { useTranslation } from '@lyftr/shared'
import { ShareImageSheet } from '../share/ShareImageSheet'
import { CARD_LABEL_KEY, ShareCard } from './ShareCard'
import type { ShareCardSheetProps } from './types'

const PREVIEW = { width: 216, height: 384 }

// Share a year's card as a 1080x1920 PNG.
export function ShareCardSheet({ open, onClose, kind, review, name, weightUnit, onShareFailed }: ShareCardSheetProps) {
  const { t } = useTranslation()
  const [showName, setShowName] = useState(true)
  const shownName = showName ? name : null

  return (
    <ShareImageSheet
      open={open}
      onClose={onClose}
      onShareFailed={onShareFailed}
      preview={PREVIEW}
      info={{ year: review.year, kind }}
      version={[kind, shownName, review.year].join()}
      words={{
        title: t('yearReview.sheet.title'),
        alt: t('yearReview.sheet.alt', { card: t(CARD_LABEL_KEY[kind]) }),
        save: t('yearReview.sheet.save'),
        share: t('yearReview.sheet.share'),
        failed: t('yearReview.sheet.failed'),
      }}
      // Only the cards that draw a name offer to hide it.
      option={name && (kind === 'hello' || kind === 'summary') ? { label: t('yearReview.sheet.showName'), value: showName, onChange: setShowName } : undefined}
    >
      <ShareCard kind={kind} review={review} name={shownName} weightUnit={weightUnit} />
    </ShareImageSheet>
  )
}
