import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Keyboard, PanResponder, Platform, ScrollView, View, type ScrollViewInstance, type ScrollViewProps, type ViewInstance } from 'react-native'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { useTranslation } from '@lyftr/shared'
import { EASING, SHEET } from '../../theme/motion'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { Button } from './Button'
import { ChevronDown, type LucideIcon } from './icons'
import { useKeyboardUp } from './KeyboardAvoid'
import { NumberKeys } from './NumberKeys'
import { RoundButton } from './RoundButton'
import { createPad, typedNow, type Pad, type PadField, type PadState } from './padState'

// The pad on a screen: the keys, the row under them and what a number looks like while typed.
// The state is padState.ts.

export type { Pad, PadField }

/** The pad of the page a number stands on, where it is not handed down. */
export const PadContext = createContext<Pad | null>(null)
export const useContextPad = () => useContext(PadContext)

const NONE = createStore<PadState>(() => ({ at: null, text: null }))

export function usePadState<T>(pad: Pad | null | undefined, select: (s: PadState) => T): T {
  return useStore(pad?.store ?? NONE, select)
}

/** A real field our own keys type into: entering it brings no keyboard up. */
export const NO_KEYBOARD = { inputMode: 'none' } as const

/**
 * For a real field on the web that starts over when it is tapped while it has the focus, as the first tap
 * does: the browser would put the caret between the old digits. A phone's own field is a screen reader's,
 * where a tap means moving the caret.
 */
export const startOver = (pad?: Pad | null, id?: string) => (Platform.OS !== 'web' ? undefined : {
  onClick: (e: { currentTarget: unknown }) => {
    (e.currentTarget as { select?: () => void }).select?.()
    if (id != null && pad?.store.getState().at === id) pad.replace()
  },
})

/** The text typed into this number, null while its own value stands. */
export function usePadText(pad: Pad | null | undefined, id: string | undefined, value: string): string | null {
  return usePadState(pad, (s) => (id != null && s.at === id ? typedNow(s, value) : null))
}

/** A keyboard to type on and a screen reader both get an ordinary field, without our keys. */
export function useOwnKeys() {
  const [reader, setReader] = useState(false)
  useEffect(() => {
    if (Platform.OS === 'web') return
    AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => {})
    const listening = AccessibilityInfo.addEventListener('screenReaderChanged', setReader)
    return () => listening?.remove()
  }, [])
  if (Platform.OS !== 'web') return !reader
  return !window.matchMedia?.('(pointer: fine)').matches
}

/**
 * A pad over numbers that register themselves, typed in the order given. One that is not on screen
 * is passed over.
 */
export function usePad(order: readonly string[]) {
  const fields = useRef(new Map<string, PadField>())
  const walk = useRef(order)
  walk.current = order
  const [made] = useState(() => {
    const pad = createPad({
      get: (id) => fields.current.get(id),
      next: (id) => {
        const at = walk.current.indexOf(id)
        return at < 0 ? null : walk.current.slice(at + 1).find((n) => fields.current.has(n)) ?? null
      },
    })
    return Object.assign(pad, {
      register: (id: string, field: PadField) => {
        // Its value moves with the key, ahead of the render that follows.
        const held: PadField = { ...field, set: (next) => {
          if (field.set(next) === false) return false
          held.value = next
          return true
        } }
        fields.current.set(id, held)
      },
      forget: (id: string) => { fields.current.delete(id) },
    })
  })
  return made
}

export type ScreenPad = ReturnType<typeof usePad>

/** Put the pad and any keyboard away; what was typed stays. */
export function putAway(pad?: Pad | null) {
  Keyboard.dismiss()
  pad?.close()
}

/** What closes a sheet or a page: with the pad up it goes first. */
export const orAway = (pad: Pad, close: () => void) => () => {
  if (pad.store.getState().at == null) close()
  else putAway(pad)
}

/**
 * Where the pad stands: whether our keys are up, whether the put-away button belongs on the row,
 * and what the main button says while a number with another after it is typed.
 */
export function useFoot(pad: Pad | null | undefined) {
  const { t } = useTranslation()
  const own = useOwnKeys()
  const at = usePadState(pad, (s) => s.at)
  const keyboard = useKeyboardUp()
  // A real field's keyboard that goes away on its own takes the typing with it.
  const was = useRef(keyboard)
  useEffect(() => {
    if (was.current && !keyboard && !own) pad?.close()
    was.current = keyboard
  }, [keyboard, own, pad])
  const name = at == null ? undefined : pad?.nextName()
  return {
    at,
    keys: at != null && own,
    keyboard,
    away: keyboard || (at != null && own),
    next: name ? t('pad.next', { name }) : undefined,
  }
}

// How far, or how fast, a pull down on the keys has to go to put them away.
const PULL = 64
const FLICK = 0.5
// Further than the keys are tall.
const BELOW = 280

// The keys under what is typed. They come up from below; a pull down follows the finger.
export function PadKeys({ pad }: { pad: Pad }) {
  const { reduced } = useMotion()
  const at = usePadState(pad, (s) => s.at)
  const own = useOwnKeys()
  if (at == null || !own) return null
  return <Rising pad={pad} decimal={pad.get(at)?.rule.mode === 'decimal'} still={reduced} />
}

function Rising({ pad, decimal, still }: { pad: Pad; decimal: boolean; still: boolean }) {
  // One value for the way in and the pull: two animation libraries on one view lost a sheet on an iPhone.
  const down = useRef(new Animated.Value(still ? 0 : BELOW)).current
  const native = Platform.OS !== 'web'
  useEffect(() => {
    if (!still) Animated.timing(down, { toValue: 0, duration: SHEET.open, easing: EASING.enter, useNativeDriver: native }).start()
    // Android's back puts the keys away before it leaves anything. A sheet's own window hands its
    // back to the sheet instead, which closes through orAway.
    if (Platform.OS === 'android') {
      const back = BackHandler.addEventListener('hardwareBackPress', () => { putAway(pad); return true })
      return () => back.remove()
    }
    // Once, as they arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [pull] = useState(() => {
    const back = () => Animated.spring(down, { toValue: 0, useNativeDriver: native, bounciness: 0 }).start()
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 10 && g.dy > Math.abs(g.dx),
      // The key the pull began on had already counted.
      onPanResponderGrant: () => pad.undoKey(),
      onPanResponderMove: (_, g) => down.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => { if (g.dy >= PULL || g.vy > FLICK) putAway(pad); else back() },
      onPanResponderTerminate: back,
      onPanResponderTerminationRequest: () => false,
    })
  })
  // Cut at its own top and bottom edge, so the keys rise from there and pass over no button.
  return (
    <View style={{ overflow: 'hidden' }}>
      <Animated.View testID="number-pad" {...pull.panHandlers} style={{ transform: [{ translateY: down }] }}>
        <NumberKeys decimal={decimal} onKey={pad.key} />
      </Animated.View>
    </View>
  )
}

// A keyboard with its way down under it.
const PutAwayGlyph = (({ color }: { color?: string }) => (
  <View className="items-center">
    <View style={{ width: 24, height: 14, borderWidth: 2, borderRadius: 4, borderColor: color }} />
    <ChevronDown size={14} color={color} />
  </View>
)) as unknown as LucideIcon

export function PutAway({ pad, size = 56 }: { pad?: Pad | null; size?: number }) {
  const { t } = useTranslation()
  return <RoundButton testID="pad-away" label={t('pad.away')} icon={PutAwayGlyph} size={size} onPress={() => putAway(pad)} />
}

/**
 * The foot of a sheet or a page: the keys, then the way to put them away beside the sheet's own
 * button, which walks from number to number first. Without `title` it is there only while typing.
 */
export function PadFoot({ pad, title, onPress, onlyTyping = false, disabled, loading, className = '', before, after }: {
  pad?: Pad | null
  title?: string
  onPress?: () => void
  /** A sheet with no button of its own at rest. */
  onlyTyping?: boolean
  disabled?: boolean
  loading?: boolean
  className?: string
  /** Round buttons either side of the main one, out of the way while a number is typed. */
  before?: ReactNode
  after?: ReactNode
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const foot = useFoot(pad)
  const shown = !onlyTyping || foot.away
  const run = () => { pad?.close(); onPress?.() }
  if (pad) pad.action.current = disabled || loading ? () => pad.close() : run
  if (!shown) return null
  return (
    <View style={{ backgroundColor: 'transparent' }}>
      {pad ? <PadKeys pad={pad} /> : null}
      <View className={`flex-row items-center gap-2.5 px-[22px] pt-3 ${className}`}>
        {foot.away ? <PutAway pad={pad} /> : before}
        <View className="min-w-0 flex-1" style={{ borderColor: colors.border }}>
          <Button
            size="pill"
            title={foot.next ?? title ?? t('common.done')}
            onPress={foot.next ? () => { pad!.next() } : run}
            disabled={!foot.next && disabled}
            loading={!foot.next && loading}
          />
        </View>
        {foot.away ? null : after}
      </View>
    </View>
  )
}

function useReveal(pad: Pad | null | undefined, scroll: RefObject<ScrollViewInstance | null>, offset: RefObject<number>, target: (at: string) => ViewInstance | null | undefined) {
  const own = useOwnKeys()
  const at = usePadState(pad, (s) => s.at)
  const find = useRef(target)
  find.current = target
  useEffect(() => {
    if (at == null || !own) return
    // Once the keys have taken their room.
    const timer = setTimeout(() => {
      const frame = scroll.current?.getNativeScrollRef?.() as ViewInstance | null | undefined
      frame?.measureInWindow((_x, top, _w, height) => {
        find.current(at)?.measureInWindow((_vx, y, _vw, h) => {
          const hidden = y + h - (top + height)
          const move = hidden > 0 ? hidden + 8 : Math.min(0, y - top)
          if (move) scroll.current?.scrollTo({ y: Math.max(0, offset.current + move), animated: true })
        })
      })
    }, 60)
    return () => clearTimeout(timer)
  }, [at, own, scroll, offset])
}

/** Scrolls the number being typed into sight where the keys, or the pad's own row, would hide it.
 *  A browser brings the field it focuses into sight by itself. */
export const useRevealTyped: typeof useReveal = Platform.OS === 'web' ? () => {} : useReveal

/** A sheet's scroll: the number being typed is brought above the keys. */
export function PadScroll({ pad, ...rest }: ScrollViewProps & { pad: Pad }) {
  const scroll = useRef<ScrollViewInstance>(null)
  const offset = useRef(0)
  useRevealTyped(pad, scroll, offset, (at) => pad.get(at)?.view?.())
  return <ScrollView ref={scroll} scrollEventThrottle={100} onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y }} keyboardShouldPersistTaps="handled" {...rest} />
}
