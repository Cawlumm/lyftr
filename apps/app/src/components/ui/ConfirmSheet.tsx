import { useId, type ReactNode } from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import type { LucideIcon } from './icons'
import { useTranslation } from '@lyftr/shared'
import { AppText } from './Typography'
import { Alert } from './Alert'
import { SheetButton } from './SheetButton'
import { Sheet, SheetHead } from './Sheet'

export interface ConfirmSheetProps {
  open: boolean
  title: string
  /** Body copy under the title (e.g. what will be deleted). */
  message: string
  /** The headline fact under the title (e.g. "42 min · 12 sets"), read before the message. */
  summary?: string
  /** Confirm button label; shows `busyLabel` while `busy`. */
  confirmLabel: string
  confirmTestID?: string
  busyLabel?: string
  cancelLabel?: string
  /** Destructive styling (red fill). */
  destructive?: boolean
  /** Beside the confirm button's label. */
  icon?: LucideIcon
  busy?: boolean
  /** Disables the confirm button until the extra input in `children` is filled in. */
  confirmDisabled?: boolean
  /** Extra input between the message and the buttons, e.g. a password the action needs. */
  children?: ReactNode
  /** Why the last confirm failed. Keeps the sheet up so the retry is under the finger
   *  that just tapped, instead of dismissing to a banner somewhere off-screen. */
  error?: string
  onConfirm: () => void
  onCancel: () => void
  /** Once the sheet has fully gone (Sheet's onClosed): for what opens another. */
  onClosed?: () => void
}

// A question in a sheet: what it asks at the head, what follows from it, then the one button
// that does it with the way out under it. A failure is said here and the sheet stays.
export function ConfirmSheet({
  open, title, message, summary, confirmLabel, confirmTestID, busyLabel, cancelLabel,
  destructive = false, icon, busy = false, confirmDisabled = false, children, error, onConfirm, onCancel, onClosed,
}: ConfirmSheetProps) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const titleId = useId()
  const messageId = useId()

  return (
    // Scrim tap and Android back both come through onClose, and neither may dismiss a
    // confirmed action still in flight: the sheet is where its failure gets reported.
    <Sheet
      open={open}
      onClose={busy ? () => {} : onCancel}
      onClosed={onClosed}
      haptic={destructive ? 'warning' : 'selection'}
      labelledBy={titleId}
      describedBy={messageId}
      width="sm"
    >
      <SheetHead title={title} titleId={titleId} />
      <ScrollView style={{ maxHeight: height * 0.7, flexGrow: 0, flexShrink: 1 }} contentContainerClassName="px-[22px]" keyboardShouldPersistTaps="handled">
        {/* One described-by target holds both, so a screen reader reads summary then message. */}
        <View nativeID={messageId} className="mb-5">
          {summary ? (
            <AppText variant="bodySemibold" className="mb-1" style={{ fontVariant: ['tabular-nums'] }}>{summary}</AppText>
          ) : null}
          <AppText variant="body" color="secondary">{message}</AppText>
        </View>

        {children ? <View className="mb-5">{children}</View> : null}

      </ScrollView>
      {/* Outside the scroll: on a small phone with the keyboard up, the answer stays in sight. */}
      <View className="px-[22px]">
        {error ? <Alert variant="error" size="compact" className="mb-4">{error}</Alert> : null}

        <View className="gap-1">
          <SheetButton
            testID={confirmTestID}
            label={busy ? (busyLabel ?? confirmLabel) : confirmLabel}
            icon={icon}
            variant={destructive ? 'destructive' : 'primary'}
            disabled={busy || confirmDisabled}
            onPress={onConfirm}
          />
          <SheetButton label={cancelLabel ?? t('common.cancel')} variant="muted" disabled={busy} onPress={onCancel} />
        </View>
      </View>
    </Sheet>
  )
}
