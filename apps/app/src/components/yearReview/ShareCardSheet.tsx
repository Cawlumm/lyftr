import { useState } from 'react'
import { useTranslation } from '@lyftr/shared'
import { ShareImageSheet } from '../share/ShareImageSheet'
import { CARD_W } from '../progress/ShareCards'
import { ShareCard, YEAR_CARD_H } from './ShareCard'
import type { ShareCardSheetProps } from './types'

const PREVIEW = { width: 270, height: (270 * YEAR_CARD_H) / CARD_W }
const PNG_W = 1080
const PNG = { width: PNG_W, height: Math.round((PNG_W * YEAR_CARD_H) / CARD_W) }

// Share the year as a picture, from whichever page: it is the year in one look.
export function ShareCardSheet({ open, onClose, review, name, weightUnit, onShareFailed }: ShareCardSheetProps) {
  const { t } = useTranslation()
  const [showName, setShowName] = useState(true)
  const shownName = showName ? name : null

  return (
    <ShareImageSheet
      open={open}
      onClose={onClose}
      onShareFailed={onShareFailed}
      preview={PREVIEW}
      info={{ year: review.year, kind: 'summary', ...PNG }}
      version={[shownName, review.year].join()}
      words={{
        title: t('yearReview.sheet.title'),
        alt: t('yearReview.sheet.alt'),
        save: t('yearReview.sheet.save'),
        share: t('yearReview.sheet.share'),
        failed: t('yearReview.sheet.failed'),
      }}
      option={name ? { label: t('yearReview.sheet.showName'), value: showName, onChange: setShowName } : undefined}
    >
      <ShareCard review={review} name={shownName} weightUnit={weightUnit} />
    </ShareImageSheet>
  )
}
