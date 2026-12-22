import { useCallback, type ComponentRef, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { Alert } from '../ui/Alert'
import { Sheet } from '../ui/Sheet'
import { SheetButton } from '../ui/SheetButton'
import { AppText } from '../ui/Typography'
import { Toggle } from '../ui/Toggle'
import {
  canShareImageFiles, prepareCardImage, saveCardImage, shareCardImage, type PreparedImage, type ShareImageInfo,
} from '../yearReview/shareImage'

export interface ShareImageSheetProps {
  open: boolean
  onClose: () => void
  /** The card, drawn as SVG at any size: the preview is the very node that gets captured. */
  children: ReactNode
  preview: { width: number; height: number }
  info: ShareImageInfo
  /** Changes when the card does, so the web draws the picture again. */
  version: string
  words: { title: string; alt: string; save: string; share: string; failed: string }
  /** One switch under the card, for what it shows. */
  option?: { label: string; value: boolean; onChange: (on: boolean) => void }
  // iOS shares after the sheet has closed, so a failure there is told by the screen.
  onShareFailed?: (message: string) => void
}

// Share a drawn card as a PNG (collapsable={false}: Android flattens a View with no visual of its own
// and capture finds nothing).
export function ShareImageSheet({ open, onClose, children, preview, info, version, words, option, onShareFailed }: ShareImageSheetProps) {
  const isWeb = Platform.OS === 'web'
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const previewRef = useRef<ComponentRef<typeof View>>(null)
  // The web download and share want the PNG already encoded: Safari drops the user gesture if the
  // image is still being drawn when navigator.share is called, so it is rendered when the sheet opens.
  const ready = useRef<Promise<PreparedImage> | null>(null)
  // iOS must not present the OS share sheet over a Modal that is still dismissing (A13).
  const pending = useRef<PreparedImage | null>(null)
  const dialogTitle = words.title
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
  }, [open, version])

  const image = useCallback(
    () => ready.current ?? prepareCardImage(previewRef.current, info),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  )

  const run = async (act: (img: PreparedImage) => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await act(await image())
    } catch (err) {
      // Not an API call: the cause is a capture or share failure on this device. Keep it in the log.
      console.warn('[share] image failed', err)
      // A failed render must not be handed back on the next tap: drop it so it is redone.
      ready.current = null
      setError(words.failed)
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
      console.warn('[share] image failed', err)
      onShareFailed?.(words.failed)
    })
  }

  return (
    <Sheet open={open} onClose={busy ? () => {} : onClose} labelledBy={titleId} width="sm" onClosed={afterClosed}>
      {/* On a short phone the card and its buttons are taller than the sheet. */}
      <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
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
                accessibilityLabel={words.alt}
                style={preview}
              >
                {children}
              </View>
            </View>
          </View>

          {option ? (
            <View className="mb-4 flex-row items-center justify-between gap-3" style={{ minHeight: 44 }}>
              <AppText variant="body" className="min-w-0 shrink">{option.label}</AppText>
              <Toggle value={option.value} onValueChange={option.onChange} accessibilityLabel={option.label} />
            </View>
          ) : null}

          {error ? <Alert variant="error" size="compact" className="mb-4">{error}</Alert> : null}

          <View className="flex-row gap-3">
            {isWeb ? (
              <View className="flex-1">
                <SheetButton
                  label={words.save}
                  variant={canShare ? 'muted' : 'primary'}
                  disabled={busy}
                  onPress={() => { void run((img) => saveCardImage(img, { dialogTitle })) }}
                />
              </View>
            ) : null}
            {canShare ? (
              <View className="flex-1">
                <SheetButton label={words.share} variant="primary" disabled={busy} onPress={() => { void share() }} />
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </Sheet>
  )
}
