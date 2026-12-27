import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, Platform, Pressable, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText, interactive } from '../ui'
import { BRAND_IMAGES } from '../ui/brand'
import { useMotion } from '../../lib/useMotion'
import { TOWER_DROP } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { PLANK } from '../dashboard/rackArt'
import type { TowerLayout } from './liftLayout'

export interface TowerWords { title: string; lines: string[]; label: string }

export const MASCOT = 138
// The height the pale stack's two lines of words take over it.
const BEFORE_WORDS = 34
export const GROUND = 22
export const BEFORE_OPACITY = { light: 0.55, dark: 0.35 } as const

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

function Plate({ at, order, fall }: { at: TowerLayout['plates'][number]; order: number; fall: boolean }) {
  const { reduced } = useMotion()
  const y = useSharedValue(0)
  useEffect(() => {
    if (!fall || reduced || order >= TOWER_DROP.plates) return
    y.value = -TOWER_DROP.from
    y.value = withDelay(TOWER_DROP.delayMs + (TOWER_DROP.plates - 1 - order) * TOWER_DROP.stepMs, withSpring(0, TOWER_DROP.spring))
  }, [fall, reduced, order, y])
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h }, moving]}>
      <Image source={at.image} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
    </Animated.View>
  )
}

/**
 * Everything lifted, a plate for a workout or a week, the newest on top, on the same board as the
 * rack. `picked` is the plate its words are about; a tap on a plate picks it, a second one opens it.
 */
export function Tower({ layout, width, words, picked, onPick, onOpen, fall, beforeWords, buddy = true, children }: {
  layout: TowerLayout
  width: number
  words?: TowerWords
  picked: number
  onPick: (index: number) => void
  onOpen?: () => void
  /** True once it has come into sight. */
  fall: boolean
  beforeWords?: string
  buddy?: boolean
  children?: ReactNode
}) {
  const { isDark, colors } = useTheme()
  const [wordsHeight, setWordsHeight] = useState(44)
  const { plates, height, pitch, centre } = layout
  // Where the finger came down: the web's press is a click, which does not say.
  const touched = useRef<number | null>(null)
  const top = plates[0]
  const at = plates[picked] ?? top
  // Plates are thinner than a finger, so the whole column is one target.
  const column = top ? { left: centre - 70, width: 140, top: top.y, height: height - top.y - 15 } : null
  const low = !layout.short && at ? height - at.y - at.h < 130 : false
  const gap = 74
  const wordsAt = layout.short ? { left: 0, right: 0, alignItems: 'center' as const }
    : low ? { right: width - centre + gap, alignItems: 'flex-end' as const } : { left: centre + gap, right: 0 }
  const middle = at ? at.y + at.h * 0.3 : 0
  const wordsTop = layout.short ? 0 : Math.max(0, Math.min(height - wordsHeight - GROUND, middle - wordsHeight / 2))
  // Words on the left can come down to where the pale stack is named; they are the ones to stay.
  const covered = low && wordsTop + wordsHeight > height - layout.beforeTop - BEFORE_WORDS
  // The pale stack's words end before the tallest stack begins: on a narrow phone they ran under it.
  const beforeRoom = Math.min(width * 0.29, Math.min(width, ...plates.map((p) => p.x)) - 6)
  return (
    <View style={{ height }}>
      {layout.before.length ? (
        <View {...HIDDEN} pointerEvents="none" needsOffscreenAlphaCompositing style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: BEFORE_OPACITY[isDark ? 'dark' : 'light'] }}>
          {[...layout.before].reverse().map((p, i) => (
            <Image key={i} source={p.image} resizeMode="stretch" style={{ position: 'absolute', left: p.x, top: p.y, width: p.w, height: p.h }} />
          ))}
        </View>
      ) : null}
      {beforeWords && !covered ? (
        <View style={{ position: 'absolute', left: 4, width: beforeRoom, bottom: layout.beforeTop }}>
          <AppText variant="caption" className="text-center text-[12.5px] leading-[15px]">{beforeWords}</AppText>
        </View>
      ) : null}
      <View {...HIDDEN} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        {/* Bottom first, so each plate lies on the one under it. */}
        {plates.map((p, order) => ({ p, order })).reverse().map(({ p, order }) => (
          <Plate key={plates.length - order} at={p} order={order} fall={fall} />
        ))}
      </View>
      {column && words ? (
        <Pressable
          // The words beside the tower are the control a keyboard or a screen reader uses.
          {...HIDDEN}
          focusable={false}
          {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
          accessible={false}
          testID="tower-column"
          onPressIn={(e) => { touched.current = e.nativeEvent.locationY }}
          onPress={() => {
            const y = touched.current
            if (y === null || !Number.isFinite(y)) return
            const i = Math.max(0, Math.min(plates.length - 1, plates.length - 1 - Math.floor((column.height - y) / pitch)))
            if (i === picked) onOpen?.()
            else onPick(i)
          }}
          style={{ position: 'absolute', ...column }}
        />
      ) : null}
      <LinearGradient pointerEvents="none" colors={PLANK} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: GROUND }} />
      {buddy ? <Image source={BRAND_IMAGES.mascotLookup} {...HIDDEN} alt="" resizeMode="contain" style={{ position: 'absolute', right: 0, bottom: -8, width: MASCOT, height: MASCOT, pointerEvents: 'none' }} /> : null}
      {at && words ? (
        <>
          {/* Words over a short stack have nothing to point from. */}
          {layout.short ? null : <View testID="tower-pointer" pointerEvents="none" style={{ position: 'absolute', top: middle, height: 2, width: 16, left: low ? centre - gap + 4 : centre + gap - 20, backgroundColor: colors.txSecondary }} />}
          <Pressable
            accessibilityRole={onOpen ? 'button' : undefined}
            accessibilityLabel={words.label}
            onPress={onOpen}
            onLayout={(e) => setWordsHeight(e.nativeEvent.layout.height)}
            className={`min-h-[44px] min-w-[44px] justify-center active:opacity-70 ${interactive('hover:opacity-80', { inset: true })}`}
            style={{ position: 'absolute', top: wordsTop, ...wordsAt }}
          >
            <AppText variant="subheading" className="text-[15px] leading-[18px]">{words.title}</AppText>
            {words.lines.map((l) => <AppText key={l} variant="caption" className="text-[13.5px] leading-[17px]">{l}</AppText>)}
          </Pressable>
        </>
      ) : null}
      {children}
    </View>
  )
}
