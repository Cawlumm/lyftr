import { useId, type ReactNode } from 'react'
import { View } from 'react-native'
import type { LucideIcon } from './icons'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'
import { Alert } from './Alert'
import { SheetButton } from './SheetButton'
import { Sheet } from './Sheet'

export interface ConfirmSheetProps {
  open: boolean
  title: string
  /** Body copy under the title (e.g. what will be deleted). */
  message: string
  /** The headline fact under the title (e.g. "42 min · 12 sets"), read before the message. */
  summary?: string
  /** Confirm button label; shows `busyLabel` while `busy`. */
  confirmLabel: string
  busyLabel?: string
  cancelLabel?: string
  /** Destructive styling (red fill + red icon badge). */
  destructive?: boolean
  /** Shown in a tinted circular badge above the title — the app-confirm idiom. */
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
}

// A polished, native-app-style confirm sheet (mirrors web WorkoutDetail's portal
// sheet). A tinted circular icon badge gives the destructive action weight, the copy
// is centered under it, and a Cancel / confirm button pair sits below. The sheet
// chrome (slide-up, scrim, insets, grabber) lives in the generic Sheet.
export function ConfirmSheet({
  open, title, message, summary, confirmLabel, busyLabel, cancelLabel,
  destructive = false, icon: Icon, busy = false, confirmDisabled = false, children, error, onConfirm, onCancel,
}: ConfirmSheetProps) {
  const { t } = useTranslation()
  const { brand, accent, isDark } = useTheme()
  const titleId = useId()
  const messageId = useId()
  // errorSoft reads on dark, error on light — same split as IconButton.
  const badgeIconColor = destructive ? (isDark ? brand.errorSoft : brand.error) : accent

  return (
    // Scrim tap and Android back both come through onClose, and neither may dismiss a
    // confirmed action still in flight: the sheet is where its failure gets reported.
    <Sheet
      open={open}
      onClose={busy ? () => {} : onCancel}
      haptic={destructive ? 'warning' : 'selection'}
      labelledBy={titleId}
      describedBy={messageId}
      width="sm"
    >
      <View className="px-6">
        {Icon ? (
          <View
            className={`mx-auto mb-4 h-14 w-14 items-center justify-center rounded-full ${
              destructive ? 'bg-error-500/15' : 'bg-brand-500/15'
            }`}
          >
            <Icon size={24} color={badgeIconColor} strokeWidth={2.2} />
          </View>
        ) : null}

        <AppText nativeID={titleId} variant="heading" className="mb-1.5 text-center">{title}</AppText>
        {summary ? (
          // One described-by target holds both, so a screen reader reads summary then message.
          <View nativeID={messageId} className="mb-6">
            <AppText variant="bodySemibold" className="mt-1 text-center" style={{ fontVariant: ['tabular-nums'] }}>{summary}</AppText>
            <AppText variant="body" color="muted" className="mt-1 text-center">{message}</AppText>
          </View>
        ) : (
          <AppText nativeID={messageId} variant="body" color="muted" className="mb-6 text-center">{message}</AppText>
        )}

        {children ? <View className="mb-5">{children}</View> : null}

        {error ? <Alert variant="error" size="compact" className="mb-5">{error}</Alert> : null}

        <View className="flex-row gap-3">
          <View className="flex-1">
            <SheetButton label={cancelLabel ?? t('common.cancel')} variant="muted" disabled={busy} onPress={onCancel} />
          </View>
          <View className="flex-1">
            <SheetButton
              label={busy ? (busyLabel ?? confirmLabel) : confirmLabel}
              variant={destructive ? 'destructive' : 'primary'}
              disabled={busy || confirmDisabled}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Sheet>
  )
}
