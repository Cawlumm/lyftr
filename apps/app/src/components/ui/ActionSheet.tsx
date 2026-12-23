import { Fragment, useId, useRef, type ReactNode } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import * as Haptics from 'expo-haptics'
import type { LucideIcon } from './icons'
import { semanticInk, useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'
import { interactive } from './interaction'
import { Sheet, SheetHead } from './Sheet'

export interface SheetAction {
  label: string
  /** Leading icon on the action's row. */
  icon?: LucideIcon
  /** Destructive actions are written in red. */
  destructive?: boolean
  /** Starts a new group: a line is drawn above it. */
  separated?: boolean
  onPress: () => void
}

interface Props {
  open: boolean
  /** What kind of thing it is (e.g. "Workout"). */
  title?: string
  /** The item the actions apply to (e.g. the workout name). */
  subtitle?: string
  /** Rich header slot — a preview of the item (thumbnail + meta). Takes precedence
   *  over title/subtitle when given, so the sheet shows what you're acting on. */
  header?: ReactNode
  actions: SheetAction[]
  cancelLabel?: string
  onClose: () => void
  /** Under the rows: what went wrong with one of them, and the way to try again. */
  note?: ReactNode
}

// A menu as a sheet: what it acts on at the head, one quiet row for each thing to do. An action's
// onPress fires *after* the sheet has gone so a follow-up modal (e.g. a delete ConfirmSheet) isn't
// presented mid-close.
export function ActionSheet({ open, title, subtitle, header, actions, cancelLabel, onClose, note }: Props) {
  const { t } = useTranslation()
  const { colors, isDark } = useTheme()
  const { height } = useWindowDimensions()
  const headingId = useId()
  const danger = semanticInk[isDark ? 'dark' : 'light'].error
  // The chosen action runs once the sheet has fully gone (Sheet's onClosed), so what it opens
  // (a ConfirmSheet, the photo picker) is never presented over a closing modal.
  const pending = useRef<(() => void) | null>(null)
  const run = (onPress: () => void) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    pending.current = onPress
    onClose()
  }
  const closed = () => {
    const next = pending.current
    pending.current = null
    next?.()
  }

  return (
    <Sheet open={open} onClose={onClose} onClosed={closed} haptic="selection" labelledBy={headingId} width="sm">
      <SheetHead
        titleId={header || title || subtitle ? headingId : undefined}
        title={subtitle ?? title}
        sub={subtitle ? title : undefined}
        onClose={onClose}
        closeLabel={cancelLabel ?? t('common.close')}
      >
        {header}
      </SheetHead>
      <ScrollView style={{ maxHeight: height * 0.65 }} contentContainerClassName="px-[14px]">
        {actions.map(({ label, icon: Icon, destructive, separated, onPress }, i) => (
          <Fragment key={i}>
          {separated && i > 0 ? <View testID="action-group" className="mx-2 my-1 h-px bg-surface-border" /> : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => run(onPress)}
            className={`min-h-14 flex-row items-center gap-[14px] rounded-2xl px-2 py-2 active:opacity-60 ${interactive('hover:opacity-70', { inset: true })}`}
          >
            {Icon ? <Icon size={22} color={destructive ? danger : colors.txPrimary} strokeWidth={2} /> : null}
            <AppText variant="bodySemibold" className="min-w-0 flex-1" style={destructive ? { color: danger } : undefined}>{label}</AppText>
          </Pressable>
          </Fragment>
        ))}
        {note}
      </ScrollView>
    </Sheet>
  )
}
