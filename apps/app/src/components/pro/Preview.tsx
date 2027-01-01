// The moving preview: each part of Pro on a plain phone, with the mascot looking over its edge. It
// takes the height the page leaves it, and the sheet cuts it off. What moves, moves on the UI thread,
// by opacity and transform.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PanResponder, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import { AppText, SR_ONLY } from '../ui'
import { BRAND_IMAGES } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import { interactive } from '../ui/interaction'
import { EASING } from '../../theme/motion'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { goals } from '../../shop/goals'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { INK } from './colors'
import { ChartScene, MoreScene, MusclesScene, WeekScene, WeightsScene, type SceneProps } from './previewScenes'
import { useKeptHeight, useTall } from './useMeasured'
import type { More } from './parts'
import type { Scene, Scenes } from './useScenes'

const WIDTH = 300
const EDGE = 9
const MASCOT = 128
/** How much of him stands above the phone's edge. */
const OVER = 74
const TALLEST = 262
/** Down to here a scene still says something. */
const SHORTEST = 118
const SHORTEST_TINY = 84
/** With less phone than this he would be most of the picture. */
const WITH_MASCOT = 145
/** The dots' own row, where he does not stand above the phone. */
const DOTS = 22
const SWIPE = 28
/** The least room it asks for. The page scrolls under its prices, so the height of the list is no reason
 *  to go without a picture. */
const leastRoom = (page: number) => (page >= 800 ? OVER + 200 : page >= 600 ? DOTS + 168 : DOTS + 116)

const { outMs, inMs, slideMs } = PRO_MOTION.preview

/** In after the one before it has gone. */
function useShown(on: boolean) {
  const { reduced } = useMotion()
  const shown = useSharedValue(on ? 1 : 0)
  useEffect(() => {
    if (reduced) shown.value = on ? 1 : 0
    else shown.value = on ? withDelay(outMs, withTiming(1, { duration: inMs })) : withTiming(0, { duration: outMs })
  }, [on, reduced, shown])
  return shown
}

const HEADER = { accessibilityRole: 'header' as const }

/** The headline of the scene that is up. All of them are laid out, so the longest makes the room. */
export function Headline({ scenes, texts, className }: { scenes: Scenes; texts: string[]; className: string }) {
  const [tall, setTall] = useKeptHeight(`headline|${className}|${texts.join('|')}`, 0)
  const most = useRef(0)
  const tell = (height: number) => { if (height > most.current) { most.current = height; setTall(height) } }
  const [opened] = useState(scenes.at)
  // A screen reader has the one the page opened with, and not the changes.
  const said = (texts[opened] ?? texts[0]).replace(/\n/g, ' ')
  const web = Platform.OS === 'web'
  return (
    <View accessible={!web} {...(web ? {} : { ...HEADER, accessibilityLabel: said })} style={{ minHeight: tall }}>
      {web ? <AppText variant="display" headingLevel={1} style={SR_ONLY}>{said}</AppText> : null}
      {texts.map((text, i) => (
        <Layer key={text} on={i === scenes.at} flows={i === 0}>
          <Line tell={tell}><AppText variant="display" role="none" className={className} style={{ color: INK }}>{text}</AppText></Line>
        </Layer>
      ))}
    </View>
  )
}

const Line = ({ tell, children }: { tell: (height: number) => void; children: ReactNode }) => <View {...HIDDEN} {...useTall(tell)}>{children}</View>

function Layer({ on, flows, children }: { on: boolean; flows?: boolean; children: ReactNode }) {
  const shown = useShown(on)
  const style = useAnimatedStyle(() => ({ opacity: shown.value }))
  return <Animated.View pointerEvents="none" style={[flows ? null : { position: 'absolute', top: 0, left: 0, right: 0 }, style]}>{children}</Animated.View>
}

export function Preview({ scenes }: { scenes: Scenes }) {
  const { t } = useTranslation()
  const { width: page, height: pageHeight } = useWindowDimensions()
  const { list, at, pick } = scenes
  const many = list.length > 1
  const [room, setRoom] = useKeptHeight('preview', leastRoom(pageHeight))
  const measured = useTall(setRoom)
  const tall = room >= OVER + WITH_MASCOT
  const height = Math.min(TALLEST, tall ? room - OVER : room - (many ? DOTS : 12))
  const width = Math.min(WIDTH, page - 44)
  // On the smallest phones less of it is shown rather than nothing: the sheet cuts it off anyway.
  const drawn = !!room && height >= (pageHeight < 600 ? SHORTEST_TINY : SHORTEST)

  const to = useRef(pick)
  const now = useRef(at)
  useEffect(() => { to.current = pick; now.current = at })
  const [swipe] = useState(() => PanResponder.create({
    // Sideways only: up and down is the page's.
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > 1.5 * Math.abs(g.dy),
    onPanResponderRelease: (_e, g) => { if (Math.abs(g.dx) > SWIPE) { haptic.select(); to.current(now.current + (g.dx < 0 ? 1 : -1)) } },
  }))

  return (
    <View testID="pro-preview-room" style={{ flexGrow: 1, minHeight: leastRoom(pageHeight) }} className="items-center justify-end" {...measured}>
      {/* The whole of the room can be swiped, not only the phone. */}
      <View testID="pro-swipe" style={StyleSheet.absoluteFill} className="items-center justify-end" {...(many ? swipe.panHandlers : {})}>
      {drawn ? (
        // Out of the flow, so that its height never asks for room of its own.
        <View testID="pro-preview" accessible accessibilityRole="image" accessibilityLabel={t('pro.preview.says', { what: list.map((s) => t(`pro.preview.names.${s}`)).join(', ') })} className="absolute bottom-0" style={{ width }}>
          <View {...HIDDEN}>
            {tall ? <Watcher up={list[at] !== 'goals'} /> : null}
            <View style={{ height, backgroundColor: '#ffffff', borderColor: INK, borderWidth: EDGE, borderBottomWidth: 0, borderTopLeftRadius: 44, borderTopRightRadius: 44, boxShadow: '0 14px 34px rgba(122,31,12,0.35)' }}>
              <View className="flex-1 overflow-hidden" style={{ borderTopLeftRadius: 44 - EDGE, borderTopRightRadius: 44 - EDGE }}>
                {list.map((scene, i) => <Screen key={scene} scene={scene} on={i === at} live={scenes.live} more={scenes.more} width={width - 2 * EDGE} height={height - EDGE} />)}
              </View>
            </View>
          </View>
        </View>
      ) : null}
      </View>
      {many && drawn ? (
        <View className="absolute left-0 flex-row pl-2.5" style={{ top: -8 }}>
          {list.map((scene, i) => (
            <Pressable key={scene} testID={`pro-dot-${scene}`} accessibilityRole="button" accessibilityLabel={t('pro.preview.show', { what: t(`pro.preview.names.${scene}`) })}
              accessibilityState={{ selected: i === at }} {...(Platform.OS === 'web' ? { 'aria-pressed': i === at } : {})}
              onPress={() => { haptic.select(); pick(i) }} className={`h-11 w-11 items-center justify-center active:opacity-60 ${interactive('hover:opacity-70')}`}>
              <View className="h-2 rounded-full" style={{ width: i === at ? 22 : 8, backgroundColor: INK, opacity: i === at ? 1 : 0.4 }} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

// He goes down behind the phone while he is on the climb himself.
function Watcher({ up }: { up: boolean }) {
  const { reduced } = useMotion()
  const down = useSharedValue(up ? 0 : 1)
  useEffect(() => {
    const to = up ? 0 : 1
    down.value = reduced ? to : withTiming(to, { duration: slideMs, easing: up ? Easing.out(Easing.back(1.4)) : EASING.exit })
  }, [up, reduced, down])
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: -24 * down.value }, { translateY: down.value * (OVER + 8) }] }))
  return <Animated.Image testID="pro-preview-mascot" source={BRAND_IMAGES.mascotFlex} resizeMode="contain" fadeDuration={0} style={[{ position: 'absolute', top: -OVER, right: -14, width: MASCOT, height: MASCOT }, style]} />
}

function Screen({ scene, on, live, more, width, height }: SceneProps & { scene: Scene; live: boolean; more: More }) {
  const { reduced } = useMotion()
  const shown = useShown(on)
  const style = useAnimatedStyle(() => ({ opacity: shown.value }))
  const Climb = goals?.ClimbPreview
  const size = { width, height, on: on && live }
  return (
    <Animated.View testID={`pro-scene-${scene}`} style={[StyleSheet.absoluteFill, style]}>
      {scene === 'week' ? <WeekScene {...size} /> : scene === 'weights' ? <WeightsScene {...size} /> : scene === 'charts' ? <ChartScene {...size} />
        : scene === 'muscles' ? <MusclesScene {...size} /> : scene === 'more' ? <MoreScene {...size} what={more} /> : Climb ? <Climb {...size} still={reduced} /> : null}
    </Animated.View>
  )
}
