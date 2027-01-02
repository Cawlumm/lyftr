import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated as RNAnimated, Modal, PanResponder, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderHandlers } from 'react-native'
import Animated, { Keyframe } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { useTranslation } from '@lyftr/shared'
import { DURATION, EASING, SHEET } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'
import { interactive } from './interaction'
import { KeyboardAvoid } from './KeyboardAvoid'
import { haptic as feel } from '../../lib/haptics'
import { SheetDepth, useCover } from '../mascot/covered'
import { SHEET_SKY, SHEET_VEIL } from './sheetColors'
import { SheetBackdrop, SheetSurface, dialogA11y, useSheetDialog } from './SheetFrame'

// Duration of the slide-up; exported so callers can time a follow-up sheet (e.g. an
// ActionSheet handing off to a ConfirmSheet) to start after this one dismisses.
export const SHEET_ANIM_MS = SHEET.open

// The sheet's title row drags it down too, as the grabber does.
const DragContext = createContext<GestureResponderHandlers | undefined>(undefined)

// How far, or how fast, a downward swipe on the grabber has to go to dismiss the sheet.
const DISMISS_DISTANCE = 90
const DISMISS_VELOCITY = 0.8

// react-native-web has no native animation module; asking for one logs a warning on every drag.
const nativeDriver = () => Platform.OS !== 'web'

type SheetHaptic = 'selection' | 'warning' | 'none'

// The dialog's width on a wide web screen; a phone always gets the full-width sheet.
const DIALOG_WIDTH = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg' } as const

const dialogEnter = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.96 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASING.enter },
})

interface Props {
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Extra bottom padding beyond the safe-area inset (px). */
  bottomInset?: number
  /** Haptic fired as the sheet opens. */
  haptic?: SheetHaptic
  /** nativeID of the visible title, which names the dialog on web. */
  labelledBy?: string
  /** nativeID of a short message that describes it (web). */
  describedBy?: string
  /** Max width when shown as a dialog on a wide web screen. */
  width?: keyof typeof DIALOG_WIDTH
  /** Called once the sheet has fully gone. On iOS that is when the native modal has finished
   *  dismissing: anything presented sooner (the photo picker, the camera, another sheet) is
   *  presented on a view controller that is leaving, and is lost or crashes the app. */
  onClosed?: () => void
  /** The bottom sheet's height on screen, for a page that keeps the line being changed above it. */
  onHeight?: (height: number) => void
}

// iOS reports the end of a modal's dismissal (onDismiss); the fallback is for one that never does.
// Also the longest a closing sheet takes to call onClosed anywhere, which is what tests wait for.
export const SHEET_CLOSE_MAX_MS = 800

// The generic bottom-sheet shell every sheet in the app is built from (ConfirmSheet,
// ActionSheet, …). Owns the device-correct behavior once, so nothing re-derives it:
//  • Insets — a SafeAreaProvider nested inside a Modal measures 0 on a real phone, so
//    we read the root provider's insets (this sits in the app tree; the Modal is just
//    a portal) and pad the sheet's bottom manually.
//  • Motion — animationType="slide" would slide the whole overlay, scrim included, up
//    from the bottom. Instead the scrim fades in place (animationType="fade") and only
//    the sheet slides, on an ease-out curve (no spring bounce).
// Children own their horizontal padding; the shell provides the sky, grabber, and
// safe bottom. Tap the scrim or pull the head down to dismiss; the sheet body stops propagation.
// While it closes it keeps showing what it last held, so a caller may clear its data at once.
// On a web screen from sm up the same content is a centred dialog instead (SheetFrame.web).
export function Sheet({
  open, onClose, children, bottomInset = 20, haptic = 'none', labelledBy, describedBy, width = 'md', onClosed, onHeight,
}: Props) {
  const insets = useSafeAreaInsets()
  const { duration, reduced } = useMotion()
  const dialog = useSheetDialog()
  const { isDark } = useTheme()
  const { height: windowHeight } = useWindowDimensions()
  const sky = SHEET_SKY[isDark ? 'dark' : 'light']
  const sheetHeight = useRef(windowHeight)
  const veil = useRef(new RNAnimated.Value(0)).current

  // Up while open, and for the length of the exit after it.
  // What lies under an open sheet holds still.
  useCover(open)
  const depth = useContext(SheetDepth)
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  const leaving = !open && shown
  const kept = useRef(children)
  if (open) kept.current = children

  // Swipe down on the grabber to dismiss. PanResponder rather than gesture-handler: a Modal is
  // its own native root, and gesture-handler needs a root view inside it to receive touches.
  // Only the grabber zone listens, so a ScrollView inside the sheet keeps its own scrolling.
  // It carries the way in and out as well: a second animation library on the same view lost the sheet
  // below the screen on an iPhone when its frame changed on the way in.
  const dragY = useRef(new RNAnimated.Value(windowHeight)).current
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const durationRef = useRef(duration)
  durationRef.current = duration
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > DISMISS_DISTANCE || g.vy > DISMISS_VELOCITY) {
          RNAnimated.timing(dragY, { toValue: 600, duration: durationRef.current(DURATION.fast), useNativeDriver: nativeDriver() }).start(() => {
            onCloseRef.current()
            // A sheet whose parent declines to close (a confirm that is mid-request) must come
            // back rather than sit invisible behind its scrim. A no-op when it did close.
            RNAnimated.spring(dragY, { toValue: 0, useNativeDriver: nativeDriver(), bounciness: 0 }).start()
          })
        } else {
          RNAnimated.spring(dragY, { toValue: 0, useNativeDriver: nativeDriver(), bounciness: 0 }).start()
        }
      },
      onPanResponderTerminate: () => {
        RNAnimated.spring(dragY, { toValue: 0, useNativeDriver: nativeDriver(), bounciness: 0 }).start()
      },
    }),
  ).current

  useEffect(() => {
    const to = (value: RNAnimated.Value, toValue: number) =>
      RNAnimated.timing(value, { toValue, duration: durationRef.current(SHEET.close), useNativeDriver: nativeDriver() })
    if (open) {
      if (reduced) dragY.setValue(0)
      else RNAnimated.timing(dragY, { toValue: 0, duration: SHEET.open, easing: EASING.enter, useNativeDriver: nativeDriver() }).start()
      to(veil, 1).start()
      return
    }
    if (reduced) {
      veil.setValue(0)
      dragY.setValue(sheetHeight.current)
      setShown(false)
      return
    }
    const out = RNAnimated.parallel([to(dragY, sheetHeight.current), to(veil, 0)])
    out.start()
    const timer = setTimeout(() => setShown(false), SHEET.close)
    return () => clearTimeout(timer)
  }, [open, reduced, dragY, veil])

  useEffect(() => {
    if (!open || haptic === 'none') return
    // Not on the web (lib/haptics.ts): a link can open a sheet before anything was pressed, and a browser reports that.
    if (haptic === 'warning') feel.warning()
    else feel.select()
  }, [open, haptic])

  // iOS keeps the Modal mounted with visible={false} until it reports the dismissal finished;
  // elsewhere the sheet unmounts at once and `onClosed` follows its exit animation.
  const ios = Platform.OS === 'ios'
  const [closing, setClosing] = useState(false)
  const wasOpen = useRef(open)
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed
  const settled = useRef(true)
  const finish = () => {
    if (settled.current) return
    settled.current = true
    setClosing(false)
    onClosedRef.current?.()
  }
  useEffect(() => {
    if (open) { wasOpen.current = true; settled.current = false; setClosing(false); return }
    if (!wasOpen.current) return
    wasOpen.current = false
    if (ios) setClosing(true)
    // Just past the exit, so what opens next is never over a sheet still on screen.
    const timer = setTimeout(finish, ios ? SHEET_CLOSE_MAX_MS : SHEET.close + 20)
    return () => clearTimeout(timer)
  }, [open, ios])

  if (!open && !shown && !closing) return null

  const surface = (
    <>
      <LinearGradient
        testID="sheet-sky"
        pointerEvents="none"
        colors={sky}
        locations={[0, 0.6, 1]}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 250 }}
      />
      <DragContext.Provider value={dialog ? undefined : pan.panHandlers}>
        {/* A sheet on its way out takes no more taps. */}
        <View style={{ pointerEvents: leaving ? 'none' : 'auto', flexShrink: 1 }}>{kept.current}</View>
      </DragContext.Provider>
    </>
  )

  return (
    <SheetDepth.Provider value={depth + 1}>
    <Modal
      visible={open || leaving}
      onDismiss={ios ? finish : undefined}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      // The veil and the sheet move themselves: the Modal's own fade would take the sheet with it.
      animationType="none"
      onRequestClose={onClose}
      {...dialogA11y(labelledBy, describedBy)}
    >
      {/* Beside KeyboardAvoid, not in it: the page behind the keyboard is dimmed too. */}
      <RNAnimated.View testID="sheet-veil" style={[StyleSheet.absoluteFill, { pointerEvents: 'none', backgroundColor: SHEET_VEIL, opacity: veil }]} />
      {/* Every sheet with a field stands on the keyboard: the Modal is its own window, which nothing
          else resizes. */}
      <KeyboardAvoid fullBleed>
        <SheetBackdrop onClose={onClose} dialog={dialog}>
          {dialog ? (
            // The width sits on a plain View: on the Animated.View carrying `entering` the class
            // did not apply (measured).
            // The surface is capped to the viewport and scrolls: a short window (a phone in landscape)
            // would otherwise clip a sheet that has no ScrollView of its own, past both edges.
            <RNAnimated.View style={{ opacity: veil, width: '100%', alignItems: 'center' }}>
              <View className={`w-full ${DIALOG_WIDTH[width]}`}>
                <Animated.View entering={reduced ? undefined : dialogEnter.duration(DURATION.base)}>
                  <SheetSurface
                    style={{ paddingBottom: bottomInset, backgroundColor: sky[2] }}
                    className="max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-[34px] pt-[22px]"
                  >
                    {surface}
                  </SheetSurface>
                </Animated.View>
              </View>
            </RNAnimated.View>
          ) : (
            <RNAnimated.View
              onLayout={(e) => {
                sheetHeight.current = e.nativeEvent.layout.height
                onHeight?.(e.nativeEvent.layout.height)
              }}
              style={{ flexShrink: 1, transform: [{ translateY: dragY }] }}
            >
              <SheetSurface
                style={{ paddingBottom: insets.bottom + bottomInset, backgroundColor: sky[2], maxHeight: windowHeight * 0.94, flexShrink: 1 }}
                className="overflow-hidden rounded-t-[34px] pt-[22px]"
              >
                {/* Grabber — signals a dismissible sheet, and is the handle you swipe down. */}
                <View testID="sheet-grabber" {...pan.panHandlers} className="absolute left-0 right-0 top-0 z-10 h-[22px] items-center pt-2">
                  <View className="h-[5px] w-[38px] rounded-full bg-tx-muted/40" />
                </View>
                {surface}
              </SheetSurface>
            </RNAnimated.View>
          )}
        </SheetBackdrop>
      </KeyboardAvoid>
    </Modal>
    </SheetDepth.Provider>
  )
}

/** A sheet's first row: what it is, one line under it, and a quiet way out on the right. */
export function SheetHead({ title, sub, titleId, onClose, closeLabel, closeName, children, right }: {
  title?: string
  sub?: string
  /** nativeID of what names the dialog (web). */
  titleId?: string
  /** Draws the way out; a question has its own at the foot instead. */
  onClose?: () => void
  closeLabel?: string
  /** What a screen reader calls it, where the word alone does not say what it closes. */
  closeName?: string
  /** A richer head than a title, such as the row the menu acts on. */
  children?: ReactNode
  /** Beside the way out, such as Reset. */
  right?: ReactNode
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const drag = useContext(DragContext)
  return (
    <View {...drag} className="min-h-[46px] flex-row items-center gap-2 px-[22px] pb-1">
      <View nativeID={titleId} className="min-w-0 flex-1">
        {children ?? (
          <>
            {title ? <AppText variant="heading" className="text-[21px] leading-[26px]">{title}</AppText> : null}
            {sub ? <AppText variant="caption" numberOfLines={2}>{sub}</AppText> : null}
          </>
        )}
      </View>
      {right}
      {onClose ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeName}
          onPress={onClose}
          className={`min-h-11 min-w-11 items-end justify-center rounded-lg active:opacity-60 ${interactive('hover:opacity-70')}`}
        >
          <AppText variant="bodySemibold" style={{ color: colors.teal }}>{closeLabel ?? t('common.close')}</AppText>
        </Pressable>
      ) : null}
    </View>
  )
}
