import { useCallback, type ComponentRef, useEffect, useId, useRef, useState } from 'react'
import { Platform, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { Alert } from '../ui/Alert'
import { Sheet } from '../ui/Sheet'
import { SheetButton } from '../ui/SheetButton'
import { AppText } from '../ui/Typography'
import { Toggle } from '../ui/Toggle'
import { CARD_LABEL_KEY, ShareCard } from './ShareCard'
import {
  canShareImageFiles, prepareCardImage, saveCardImage, shareCardImage, type PreparedImage,
} from './shareImage'
import type { ShareCardSheetProps } from './types'

const PREVIEW_W = 216
const PREVIEW_H = 384

// Share the card as a 1080x1920 PNG. The preview is the very node that gets captured, laid out on
// screen (collapsable={false}: Android flattens a View with no visual of its own and capture finds nothing).
export function ShareCardSheet({ open, onClose, kind, review, name, weightUnit, onShareFailed }: ShareCardSheetProps) {
  const { t } = useTranslation()
  const isWeb = Platform.OS === 'web'
  const titleId = useId()
  const [showName, setShowName] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const previewRef = useRef<ComponentRef<typeof View>>(null)
  // The web download and share want the PNG already encoded: Safari drops the user gesture if the
  // image is still being drawn when navigator.share is called, so it is rendered when the sheet opens.
  const ready = useRef<Promise<PreparedImage> | null>(null)
  // iOS must not present the OS share sheet over a Modal that is still dismissing (A13).
  const pending = useRef<PreparedImage | null>(null)
  const shownName = showName ? name : null
  const info = { year: review.year, kind }
  const dialogTitle = t('yearReview.sheet.title')
  const canShare = !isWeb || canShareImageFiles()

  useEffect(() => {
    if (!open) return
    setError('')
    if (!isWeb) return
    ready.current = null
    const timer = setTimeout(() => {
      const p = prepareCardImage(previewRef.current, info)
      p.catch(() => {})
      ready.current = p
    }, 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, shownName, review.year])

  const image = useCallback(
    () => ready.current ?? prepareCardImage(previewRef.current, info),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, review.year],
  )

  const run = async (act: (img: PreparedImage) => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await act(await image())
    } catch (err) {
      // Not an API call: the cause is a capture or share failure on this device. Keep it in the log.
      console.warn('[yearReview] share image failed', err)
      // A failed render must not be handed back on the next tap: drop it so it is redone.
      ready.current = null
      setError(t('yearReview.sheet.failed'))
    } finally {
      setBusy(false)
    }
  }

  const share = () => run(async (img) => {
    if (Platform.OS === 'ios') {
      pending.current = img
      onClose()
      return
    }
    await shareCardImage(img, { dialogTitle })
  })

  const afterClosed = () => {
    const img = pending.current
    pending.current = null
    if (img) shareCardImage(img, { dialogTitle }).catch((err) => {
      console.warn('[yearReview] share image failed', err)
      onShareFailed?.(t('yearReview.sheet.failed'))
    })
  }

  const alt = t('yearReview.sheet.alt', { card: t(CARD_LABEL_KEY[kind]) })

  return (
    <Sheet open={open} onClose={busy ? () => {} : onClose} labelledBy={titleId} width="sm" onClosed={afterClosed}>
      <View className="px-6">
        <AppText nativeID={titleId} variant="heading" className="mb-4 text-center">{dialogTitle}</AppText>

        <View className="mb-4 items-center">
          {/* Rounded on screen only: the captured view is square, or the shared PNG gets
              transparent corners that show black wherever alpha is dropped. */}
          <View style={{ borderRadius: 12, overflow: 'hidden' }}>
            <View
              ref={previewRef}
              collapsable={false}
              accessible
              accessibilityRole="image"
              accessibilityLabel={alt}
              style={{ width: PREVIEW_W, height: PREVIEW_H }}
            >
              <ShareCard kind={kind} review={review} name={shownName} weightUnit={weightUnit} />
            </View>
          </View>
        </View>

        {/* Only the cards that draw a name offer to hide it. */}
        {name && (kind === 'hello' || kind === 'summary') ? (
          <View className="mb-4 flex-row items-center justify-between" style={{ minHeight: 44 }}>
            <AppText variant="body">{t('yearReview.sheet.showName')}</AppText>
            <Toggle value={showName} onValueChange={setShowName} accessibilityLabel={t('yearReview.sheet.showName')} />
          </View>
        ) : null}

        {error ? <Alert variant="error" size="compact" className="mb-4">{error}</Alert> : null}

        <View className="flex-row gap-3">
          {isWeb ? (
            <View className="flex-1">
              <SheetButton
                label={t('yearReview.sheet.save')}
                variant={canShare ? 'muted' : 'primary'}
                disabled={busy}
                onPress={() => { void run((img) => saveCardImage(img, { dialogTitle })) }}
              />
            </View>
          ) : null}
          {canShare ? (
            <View className="flex-1">
              <SheetButton label={t('yearReview.sheet.share')} variant="primary" disabled={busy} onPress={() => { void share() }} />
            </View>
          ) : null}
        </View>
      </View>
    </Sheet>
  )
}
