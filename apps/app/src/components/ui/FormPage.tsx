import { type ComponentProps, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Platform, ScrollView, View, type ScrollViewInstance } from 'react-native'
import { router, usePreventRemove, type Href } from 'expo-router'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { Trash2 } from './icons'
import { Alert } from './Alert'
import { Field } from './Field'
import { AppText } from './Typography'
import { Button } from './Button'
import { ConfirmSheet } from './ConfirmSheet'
import { ContentColumn } from './ContentColumn'
import { PageHeader } from './PageHeader'
import { KeyboardAvoid, useKeyboardUp } from './KeyboardAvoid'
import { Sky } from './Sky'
import { PadKeys, PutAway, useFoot, useRevealTyped, type Pad } from './Pad'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useTabBarInset } from '../shell/barLayout'

// The unsaved-changes guard. While `dirty`, anything that would leave the screen (the back arrow,
// the system back, a browser Back) stops at a "Discard changes?" sheet. A save that navigates
// away itself calls `allowLeave()` first, or it would be stopped by its own page.
export function useDiscardGuard(dirty: boolean) {
  const [open, setOpen] = useState(false)
  // Once the page is on its way out the guard also comes off for the render after, as
  // usePreventRemove expects; disabling it alone left it "still true" (a warning on every save).
  const [leaving, setLeaving] = useState(false)
  const repeatRef = useRef<(() => void) | null>(null)
  const disable = usePreventRemove(dirty && !leaving, ({ repeat }) => { repeatRef.current = repeat; setOpen(true) })
  const allowLeave = () => { setLeaving(true); disable() }
  return {
    open,
    allowLeave,
    stay: () => setOpen(false),
    discard: () => { setOpen(false); allowLeave(); repeatRef.current?.() },
  }
}
// A form's text field.
export function FormField(props: ComponentProps<typeof Field>) {
  return <Field {...props} />
}

export type DiscardGuard = ReturnType<typeof useDiscardGuard>

interface Props {
  title: string
  subtitle?: ReactNode
  /** Where Back goes; defaults to history back, or `fallback` when there is none. */
  onBack?: () => void
  fallback?: Href
  guard?: DiscardGuard
  primary: { label: string; /** Shown beside the spinner while `busy`. */ busyLabel?: string; onPress: () => void; busy?: boolean; disabled?: boolean; /** Tapped while disabled: say what is missing. */ onDisabledPress?: () => void }
  /** Beside the primary (Cancel). It leaves through the same Back, so the discard guard covers it. */
  secondary?: { label: string; onPress: () => void }
  /** Replaces the primary button when the page needs another pair of actions after a save. */
  footer?: ReactNode
  /** What the last action said, shown above the button it came from. */
  error?: string | null
  /** A quiet line in the same slot as the error: what the primary is waiting for. An error replaces it. */
  hint?: string | null
  onRetry?: () => void
  destructive?: { label: string; confirmTitle: string; confirmMessage: string; confirmLabel: string; onConfirm: () => Promise<void> | void; failedMessage: string }
  scrollRef?: RefObject<ScrollViewInstance | null>
  /** The pad of the page's numbers: its keys stand over the footer, and the primary walks. */
  pad?: Pad
  children: ReactNode
}

const STACK_BELOW = 360
// A side button on the row: its label's width (never narrower than 96), leaving the rest to the primary.
const SIDE = 'min-w-24 px-5'

// The page every full-screen form is built from: header with Back, a scroll that gives way to the
// keyboard, and a footer pinned above it holding the one primary action and whatever it just said.
export function FormPage({
  title, subtitle, onBack, fallback, guard, primary, secondary, footer, error, hint, onRetry, destructive, scrollRef, pad, children,
}: Props) {
  const { t } = useTranslation()
  const { lg, width } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  // On a row the secondary takes its label's width and the primary the rest. Below this width
  // even that leaves a long primary label too little room (it is cut to one line, not wrapped),
  // so the primary goes full width above the secondary. 360 and up keep the pair on one row.
  const stacked = !wide && width < STACK_BELOW && !!(secondary || (error && onRetry))
  const foot = useFoot(pad)
  const own = useRef<ScrollViewInstance>(null)
  const scroll = scrollRef ?? own
  const offset = useRef(0)
  useRevealTyped(pad, scroll, offset, (at) => pad?.get(at)?.view?.())
  const press = () => { pad?.close(); primary.onPress() }
  if (pad) pad.action.current = primary.busy || primary.disabled ? () => pad.close() : press
  const primaryButton = (
    <Button
      className={wide ? 'min-w-40' : stacked ? '' : 'flex-1'}
      title={foot.next ?? primary.label}
      onPress={foot.next ? () => { pad!.next() } : press}
      loading={primary.busy}
      loadingTitle={primary.busyLabel}
      numberOfLines={1}
      disabled={!foot.next && primary.disabled}
      onDisabledPress={primary.onDisabledPress}
    />
  )
  // Outside the tabs no bar holds the page up: there the phone's own strip at the bottom is left free.
  const { bottom } = useSafeAreaInsets()
  const footInset = useTabBarInset() || bottom
  const keyboardUp = useKeyboardUp()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const back = () => {
    if (onBack) onBack()
    else if (router.canGoBack()) router.back()
    else if (fallback) router.replace(fallback)
  }

  const remove = useAsyncAction(async () => {
    await destructive?.onConfirm()
    setConfirmOpen(false)
  }, destructive?.failedMessage ?? '')

  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top']}>
      <Sky page />
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="medium">
        <KeyboardAvoid>
          <ScrollView
            ref={scroll}
            onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y }}
            scrollEventThrottle={100}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            // Out to the column's edge: a scroll view cuts off what reaches past it, as the back button does.
            style={{ marginHorizontal: -20 }}
            contentContainerStyle={{ paddingBottom: 16, paddingHorizontal: 20 }}
          >
            {/* A tap on space that is not a control puts the keyboard away without a wrapper here:
                keyboardShouldPersistTaps="handled" makes the ScrollView itself dismiss it for a tap no
                child handled. A Pressable around the content became one TalkBack focus target. */}
            <View className="gap-4 pb-4">
              <PageHeader back={{ onPress: back, label: t('common.goBack') }} title={title} subtitle={subtitle} />
              {children}
              {destructive ? (
                <Button variant="danger" title={destructive.label} onPress={() => setConfirmOpen(true)} />
              ) : null}
            </View>
          </ScrollView>

          {pad ? <PadKeys pad={pad} /> : null}
          {/* No line under the keys: the last row stood on it and read as cut off. A gap there instead took
              its height from the form, and cut the line above the keys. */}
          <View testID="form-foot" className={`gap-3 border-t ${foot.keys ? 'border-transparent' : 'border-surface-border'} bg-surface-base pb-2 pt-3 ${wide ? '' : '-mx-5 px-5'}`} style={{ marginBottom: keyboardUp ? 0 : footInset }}>
            {error ? (
              <Alert variant="error" size="compact">{error}</Alert>
            ) : hint ? (
              <AppText variant="caption" color="secondary">{hint}</AppText>
            ) : null}
            {footer ?? (
              <View className={wide ? 'flex-row justify-end gap-3' : stacked ? 'gap-3' : 'flex-row gap-3'}>
                {foot.away && !stacked ? <PutAway pad={pad} size={48} /> : null}
                {stacked ? primaryButton : null}
                {secondary ? <Button className={wide ? 'min-w-32' : stacked ? '' : SIDE} variant="secondary" title={secondary.label} onPress={secondary.onPress} disabled={primary.busy} /> : null}
                {error && onRetry ? <Button className={wide ? 'min-w-32' : stacked ? '' : SIDE} variant="secondary" title={t('common.tryAgain')} onPress={onRetry} /> : null}
                {stacked ? null : primaryButton}
              </View>
            )}
          </View>
        </KeyboardAvoid>
      </ContentColumn>

      {destructive ? (
        <ConfirmSheet
          open={confirmOpen}
          icon={Trash2}
          destructive
          title={destructive.confirmTitle}
          message={destructive.confirmMessage}
          confirmLabel={destructive.confirmLabel}
          busy={remove.busy}
          error={remove.error ?? undefined}
          onConfirm={() => { void remove.run() }}
          onCancel={() => setConfirmOpen(false)}
        />
      ) : null}
      {guard ? (
        <ConfirmSheet
          open={guard.open}
          destructive
          title={t('common.discardTitle')}
          message={t('common.discardMessage')}
          confirmLabel={t('common.discardConfirm')}
          cancelLabel={t('common.keepEditing')}
          onConfirm={guard.discard}
          onCancel={guard.stay}
        />
      ) : null}
    </SafeAreaView>
  )
}
