// The climb: plates as stepping stones up to the goal, joined by dots. Passed plates in colour with a
// tick, the ones to come grey, and the one he stands on filling with colour as the best so far nears
// its test. When he has got further than it last showed, it walks him there (`walk`).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, Pressable, ScrollView, View, type ImageSourcePropType, type ScrollViewInstance } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { useTranslation } from '@lyftr/shared'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'
import { AppText, COMPACT_MAX_FONT_SCALE, interactive } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { Icon } from '../ui/Icon'
import { BackButton } from '../ui/BackButton'
import { Check } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { GREEN, tones, VIOLET, VIOLET_NIGHT } from './colors'
import { GREY_PLATE, plateColor, useClimbPictures, type Pictures } from './climbArt'
import { GoalBar, GoalPlate, PLATE_SHAPE } from './GoalArt'
import { GearedMascot } from './gear'
import type { Gear } from './rewards'
import { Trail } from './Trail'
import { useWalk, type Played } from './useWalk'
import { CROUCH, frameAt, LAND, landing, through, type Span, type Timeline } from './walk'
import { hopSet, turned } from './hopFrames'
import { useWalkClock, type Clock } from './walkClock'
import { stepName, stepsOf } from './words'

const WEEK_PLATE: ImageSourcePropType = require('../../../assets/gym/p2-bright.webp')

// Where each plate stands across the page, as shares of the room beside it.
export const ACROSS = [0.44, 0.79, 0.22, 0.55, 0.12, 0.62, 0.3]
const MASCOT = 132
const GOAL_H = 118
const ON_HEADER = 'rgba(255,255,255,0.17)'

interface Props {
  goal: Goal
  /** The step the person is on; one past the last when the goal is reached. */
  step: number
  bubble?: string
  /** How close the best so far is to the current step's test, 0 to 1. */
  fill: number
  weeks: number
  worn: readonly Gear[]
  onBack: () => void
  onThings: () => void
  /** The steps whose plates are earned (`rewards`). */
  plates: ReadonlySet<number>
  onPlate: (step: number) => void
  /** A walk has ended, or was touched away. */
  onWalked?: () => void
  /** The sheet at the foot: the start button and what stands with it. */
  children: ReactNode
}

export function Climb({ goal, step: stepNow, bubble, fill: fillNow, weeks, worn, plates, onBack, onThings, onPlate, onWalked, children }: Props) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const { top, bottom } = useSafeAreaInsets()
  const c = tones(isDark)
  const of = stepsOf(goal)
  const pictures = useClimbPictures(worn)
  const { play, step, fill } = useWalk(goal, stepNow, fillNow, pictures)
  const on = Math.min(step, of)
  const says = step > of ? t('goals.climb.done') : t('goals.climb.arrived', { step: on, of, name: stepName(t, goal, on) })
  const clock = useWalkClock(play, of, says)
  // Without its pictures there is no walk, and what waits for one goes on.
  const walked = (!!play && clock.done) || (pictures === 'late' && !!onWalked)
  useEffect(() => {
    if (walked) onWalked?.()
    // Once a walk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walked, play?.id])
  return (
    // A touch anywhere ends a walk at once, and goes on to whatever it was meant for.
    <View testID="goal-climb" className="flex-1" style={{ backgroundColor: c.sky[2] }} onStartShouldSetResponderCapture={() => { clock.finish(); return false }}>
      <LinearGradient pointerEvents="none" colors={[...c.sky]} locations={[0, 0.6, 1]} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
      <View className="z-10 rounded-b-[30px]" style={{ backgroundColor: isDark ? VIOLET_NIGHT : VIOLET, paddingTop: Math.max(top, 10) }}>
        <View className="w-full max-w-[460px] self-center px-5 pb-3.5">
          <View className="min-h-11 flex-row items-center justify-between gap-2">
            <BackButton label={t('common.goBack')} onPress={onBack} color="#ffffff" />
            <Pressable accessibilityRole="button" onPress={onThings}
              className={`min-h-11 flex-row items-center rounded-full px-4 active:opacity-60 ${interactive('hover:opacity-80')}`} style={{ backgroundColor: ON_HEADER }}>
              <AppText variant="heading" role="none" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[16px] leading-[20px]" style={{ color: '#ffffff' }}>{t('goals.yourThings')}</AppText>
            </Pressable>
          </View>
          <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <View className="min-w-0 shrink grow">
              <AppText variant="bodySemibold" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[14px]" style={{ color: '#ffffff' }}>{t('goals.stepOf', { step: on, of })}</AppText>
              {/* The bar stands still over the climb: its words stop growing where the stones' do. */}
              <AppText variant="display" headingLevel={1} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[30px] leading-[36px]" style={{ color: '#ffffff' }}>{stepName(t, goal, on)}</AppText>
            </View>
            {weeks > 1 ? (
              <View accessible accessibilityLabel={t('goals.weeksSays', { count: weeks })} className="min-h-11 flex-row items-center gap-2 rounded-full px-3.5" style={{ backgroundColor: ON_HEADER }}>
                <Image source={WEEK_PLATE} resizeMode="contain" style={{ width: 22, height: 22 }} {...HIDDEN} />
                <AppText variant="heading" role="none" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[16px] leading-[20px]" style={{ color: '#ffffff' }}>{t('goals.weeks', { count: weeks })}</AppText>
              </View>
            ) : null}
          </View>
        </View>
      </View>
      <Stones goal={goal} step={step} bubble={bubble} fill={fill} worn={worn} plates={plates} onPlate={onPlate} play={play} clock={clock} pictures={pictures} />
      <View className="rounded-t-[28px]" style={{ backgroundColor: colors.base }}>
        <View className="w-full max-w-[460px] gap-1 self-center px-5 pt-4" style={{ paddingBottom: Math.max(bottom + 8, 26) }}>{children}</View>
      </View>
    </View>
  )
}

type StonesProps = Pick<Props, 'goal' | 'step' | 'bubble' | 'fill' | 'worn' | 'plates' | 'onPlate'> & { play: Played['play']; clock: Clock; pictures: Pictures }

/** How much of his own plate is coloured: a little from the start shows which one is his. */
const amount = (share: number) => 0.3 + 0.7 * Math.max(0, Math.min(1, share))

function Stones({ goal, step, bubble, fill, worn, plates, onPlate, play, clock, pictures }: StonesProps) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const c = tones(isDark)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const of = stepsOf(goal)
  const on = Math.min(step, of)
  // The last step has its stone only while he is on it: the goal above stands for it otherwise.
  const count = on === of ? of : of - 1
  const w = Math.min(box.w, 460)
  const plateW = w < 340 ? 96 : of > 6 ? 108 : 122
  const plateH = plateW * PLATE_SHAPE
  const mascot = w < 340 ? 116 : MASCOT
  // Above his plate there is room for him, handle and all, and for the dots that lead on.
  const aboveHim = mascot + plateH + 14
  let topRoom = on === count ? GOAL_H + mascot + 14 : GOAL_H + 36
  const room = box.h - topRoom - plateH - aboveHim
  // Never so close that the dots have no space to cross between two plates.
  const gap = Math.max(plateH + 24, Math.min(104, room / Math.max(1, count - 2)))
  const gapAfter = (n: number) => (n === on ? Math.max(gap, aboveHim) : gap)
  let need = topRoom + plateH + 12
  for (let n = 1; n < count; n++) need += gapAfter(n)
  let height = Math.max(box.h, need)
  // The goal is never cut by the header: where opening at him would slice it, the page opens at the
  // top if he fits there, and else has the room above that puts the goal wholly out of sight.
  const goalEnd = 14 + GOAL_H + 8
  let under = 0
  for (let n = 1; n < on && n < count; n++) under += gapAfter(n)
  const hisY = height - plateH - 12 - under
  const fitsAtTop = hisY + plateH + 8 <= box.h
  const raw = Math.max(0, Math.min(height - box.h, hisY - mascot))
  if (box.h && !fitsAtTop && raw > 0 && raw < goalEnd) {
    topRoom += goalEnd - raw
    height += goalEnd - raw
  }
  const spots: { x: number; y: number }[] = []
  for (let n = 1, y = height - plateH - 12; n <= count; y -= gapAfter(n), n++) spots.push({ x: ACROSS[(n - 1) % ACROSS.length] * (w - plateW), y })
  const spot = (n: number) => spots[Math.min(n, count) - 1]
  const here = spot(on)
  const rightSide = here.x + plateW / 2 > w / 2
  const within = (y: number) => Math.max(0, Math.min(height - box.h, y))
  // It opens at the bottom, where the passed plates are, unless that would push him off the top.
  const open = fitsAtTop && within(here.y - mascot) < goalEnd ? 0 : within(here.y - mascot)
  const { line, done, t: time } = clock
  const walk = play?.walk
  const legs = line?.legs ?? []
  const legOf = (n: number) => legs.find((l) => l.step === n)
  const scroll = useRef<ScrollViewInstance>(null)
  const to = (y: number, animated: boolean) => scroll.current?.scrollTo({ y, animated })
  // On a walk the view starts where he does and goes up with him.
  const start = !done && walk?.kind === 'walk' ? within(spot(walk.from).y - mascot) : open
  const settle = () => to(start, false)
  useEffect(() => {
    if (done || walk?.kind !== 'walk') { to(open, false); return }
    to(start, false)
    // The last dots run on to the goal: the view goes up to see them get there.
    const later = legs.map((l) => (l.hop
      ? setTimeout(() => to(l.step + 1 === on ? open : within(spot(l.step + 1).y - box.h / 2), true), landing(l.hop) - (l.hop[1] - l.hop[0]) * (LAND - CROUCH))
      : setTimeout(() => to(0, true), l.dots[0])))
    return () => later.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, done, play?.id, box.h > 0])
  const [away, setAway] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  // Where the dots leave a plate and where they reach one. From his, they start above his head.
  const leaves = (n: number) => ({ x: spot(n).x + plateW / 2, y: n === on && step <= of ? spot(n).y + 14 - mascot * 0.9 - 6 : spot(n).y - 4 })
  const reaches = (n: number) => ({ x: spot(n).x + plateW / 2, y: spot(n).y + plateH + 4 })
  const goalFoot = { x: w - 20 - Math.min(186, w * 0.5) / 2, y: 14 + GOAL_H + 2 }

  const bubbleShown = useAnimatedStyle(() => ({ opacity: line && walk && walk.kind !== 'fill' ? through(time.value, line.settle) : 1 }), [line, walk])
  const fade = useSharedValue(1)
  useEffect(() => {
    if (!clock.faded) return
    fade.value = 0
    fade.value = withTiming(1, { duration: 200 })
  }, [clock.faded, play?.id, fade])
  const faded = useAnimatedStyle(() => ({ opacity: fade.value }))
  // In as one, a beat after the pictures are there: the browser draws each a little after it is asked.
  const arrived = useSharedValue(0)
  useEffect(() => {
    if (pictures !== 'loading' && box.h > 0) arrived.value = withDelay(80, withTiming(1, { duration: 180 }))
  }, [pictures, box.h, arrived])
  const arriving = useAnimatedStyle(() => ({ opacity: arrived.value }))
  // A walk starts once the page can be seen whole: measured, with its pictures.
  const seen = box.h > 0 && pictures === 'ready'
  useEffect(() => {
    if (seen) clock.ready()
    // Once it can be seen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen])

  return (
    <View className="flex-1" onLayout={(e) => { setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }) }}>
      {box.h ? (
        <Animated.View style={[{ flex: 1 }, arriving]}>
        <ScrollView ref={scroll} style={{ opacity: pictures === 'loading' ? 0 : 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center' }} onContentSizeChange={settle}
          scrollEventThrottle={32} onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y
            setAway(done && Math.abs(y - open) > 140)
            setScrolled(y > 4)
          }}>
          <Animated.View style={[{ width: w, height }, faded]}>
            {spots.map((_, i) => {
              const n = i + 1
              // The last dots run on to the goal; they are behind him once its last step is.
              const step_ = n === count ? of : n
              return <Trail key={n} from={leaves(n)} to={n === count ? goalFoot : reaches(n + 1)} behind={plates.has(step_)} span={done ? undefined : legOf(step_)?.dots} t={time} isDark={isDark} />
            })}
            <GoalTop goal={goal} width={w} onPress={() => onPlate(of)} />
            {spots.map((p, i) => {
              const n = i + 1
              const current = n === on && step <= of
              // His own plate stays the one filling, even when it was passed before a step back.
              const passed = !current && plates.has(n)
              const leg = done ? undefined : legOf(n)
              const lit = passed || current
              const label = stepName(t, goal, n)
              const left = p.x + plateW / 2 > w / 2
              // What his plate fills up from: where it stood, or nothing if he has just got there.
              const was = walk?.kind === 'fill' ? amount(walk.fill) : 0
              return (
                <Pressable key={n} testID={`goal-plate-${n}`} accessibilityRole="button" onPress={() => onPlate(n)}
                  accessibilityLabel={t(passed ? 'goals.climb.passed' : current ? 'goals.climb.now' : 'goals.climb.ahead', { name: label, step: n })}
                  className="active:opacity-80" style={{ position: 'absolute', top: p.y, left: left ? 8 : p.x, right: left ? w - p.x - plateW : 8, minHeight: Math.max(44, plateH), flexDirection: left ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: plateW, height: plateH }} {...HIDDEN}>
                    <Image source={passed && !leg ? plateColor(n) : GREY_PLATE} resizeMode="contain" style={{ width: plateW, height: plateH, opacity: lit ? 1 : isDark ? 0.55 : 0.9 }} />
                    {current ? <Fill source={plateColor(n)} width={plateW} height={plateH} from={was} to={amount(fill)} span={done ? undefined : line!.settle} t={time} /> : null}
                    {passed && leg ? <Fill source={plateColor(n)} width={plateW} height={plateH} from={walk?.kind === 'walk' && walk.from === n ? amount(walk.fill) : 0} to={1} span={leg.fill} t={time} /> : null}
                    {passed ? <Tick span={leg?.check} t={time} /> : null}
                  </View>
                  {/* His own goes without its name, and so does one the bubble stands beside. */}
                  {current || (n === on && bubble) ? null : (
                    <AppText variant="heading" role="none" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className={`flex-1 text-[15.5px] leading-[19px] ${left ? 'text-right' : ''}`} style={{ color: lit ? colors.txPrimary : colors.txSecondary }}>{label}</AppText>
                  )}
                </Pressable>
              )
            })}
            <Hopper size={mascot} at={(n) => toMascot(spot(Math.min(n, of)), plateW, mascot)} on={on} line={done ? null : line} play={play} t={time} worn={worn} pose={step > of && done ? 'mascotParty' : 'mascotLookup'} />
            {/* It grows upwards beside him: below his plate are the passed ones. */}
            {bubble ? (
              <Animated.View style={[{ position: 'absolute', flexDirection: 'row', alignItems: 'center', bottom: height - here.y - plateH, left: rightSide ? 12 : here.x + plateW + 4, right: rightSide ? w - here.x + 4 : 12, justifyContent: rightSide ? 'flex-end' : 'flex-start' }, done ? undefined : bubbleShown]} pointerEvents="none">
                <View className={`shrink rounded-2xl py-2.5 ${w < 340 ? 'px-2.5' : 'px-4'}`} style={{ backgroundColor: c.card, borderBottomWidth: 4, borderBottomColor: c.edge }}>
                  <AppText variant="heading" role="none" maxFontSizeMultiplier={w < 340 ? 1.1 : COMPACT_MAX_FONT_SCALE} className="text-[17px] leading-[21px]" style={{ color: isDark ? c.pickInk : VIOLET }}>{bubble}</AppText>
                </View>
              </Animated.View>
            ) : null}
          </Animated.View>
        </ScrollView>
        </Animated.View>
      ) : null}
      {/* What has gone up under the header fades there rather than being cut. */}
      {scrolled ? <LinearGradient pointerEvents="none" colors={[c.sky[0], `${c.sky[0]}00`]} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 24 }} /> : null}
      {away ? (
        <Pressable accessibilityRole="button" onPress={() => { scroll.current?.scrollTo({ y: open, animated: true }) }}
          className={`absolute bottom-3 right-4 min-h-11 justify-center rounded-full px-4 active:opacity-70 ${interactive('hover:opacity-85')}`} style={{ backgroundColor: c.card, borderWidth: 2, borderColor: c.edge }}>
          <AppText variant="heading" role="none" className="text-[15px] leading-[19px]">{t('goals.climb.mine')}</AppText>
        </Pressable>
      ) : null}
    </View>
  )
}

// The colour rising up a plate, moved rather than resized: the window comes up and the picture in it
// goes down as far, so it stays where the plate is.
export function Fill({ source, width, height, from, to, span, t }: { source: ImageSourcePropType; width: number; height: number; from: number; to: number; span?: Span; t: SharedValue<number> }) {
  // Each reads the clock itself: a worklet follows only the values it names.
  const window = useAnimatedStyle(() => ({ transform: [{ translateY: height * (1 - (span ? from + (to - from) * through(t.value, span) : to)) }] }), [height, from, to, span])
  const picture = useAnimatedStyle(() => ({ transform: [{ translateY: -height * (1 - (span ? from + (to - from) * through(t.value, span) : to)) }] }), [height, from, to, span])
  return (
    <Animated.View testID="goal-fill" style={[{ position: 'absolute', left: 0, top: 0, overflow: 'hidden', width, height }, window]}>
      <Animated.View style={picture}>
        <Image source={source} resizeMode="contain" style={{ width, height }} />
      </Animated.View>
    </Animated.View>
  )
}

// A badge at the edge: a tick across the plate's hole reads as broken. On a walk it pops in.
export function Tick({ span, t }: { span?: Span; t: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const k = span ? through(t.value, span) : 1
    return { opacity: Math.min(1, k * 3), transform: [{ scale: 0.6 + 0.4 * k + 0.25 * Math.sin(Math.PI * k) }] }
  }, [span])
  return (
    <Animated.View style={[{ position: 'absolute', right: -2, top: -8 }, style]}>
      <View className="h-7 w-7 items-center justify-center rounded-full border-2 border-white" style={{ backgroundColor: GREEN }}>
        <Icon icon={Check} size={16} color="#ffffff" strokeWidth={4.2} />
      </View>
    </Animated.View>
  )
}

export const toMascot = (spot: { x: number; y: number }, plateW: number, size: number) => ({ x: spot.x + plateW / 2 - size / 2, y: spot.y + 14 - size * 0.94 })

function GoalTop({ goal, width, onPress }: { goal: Goal; width: number; onPress: () => void }) {
  const { t } = useTranslation()
  const w = Math.min(186, width * 0.5)
  const name = t(`goals.name.${goal}`)
  return (
    <Pressable testID="goal-top" accessibilityRole="button" accessibilityLabel={t('goals.climb.goal', { name })} onPress={onPress}
      className="absolute items-center active:opacity-80" style={{ right: 20, top: 14, width: w, height: GOAL_H }}>
      {goal === 'pullup' ? <GoalBar /> : <GoalPlate />}
      <View className="absolute w-full px-6" style={{ top: goal === 'pullup' ? 24 : 62 }} {...HIDDEN}>
        {/* A text for each word: the lettering has no no-break hyphen, and one text broke "push-ups" at its own. */}
        <View className="flex-row flex-wrap justify-center" style={{ columnGap: 4 }}>
          {name.split(' ').map((word, i) => (
            <AppText key={i} variant="display" role="none" numberOfLines={1} maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[17px] leading-[21px]">{word}</AppText>
          ))}
        </View>
      </View>
    </Pressable>
  )
}

const HOP_HEIGHT = 22
const SETTLE_MS = 220
/** How far he leans the way he goes, in degrees. */
const LEAN = 5

/** 0 to 1 and back over a span of a hop. */
function bump(k: number, from: number, to: number): number {
  'worklet'
  return Math.sin(Math.PI * through(k, [from, to]))
}

// He stands on the current plate. On a walk he hops up to it from plate to plate: a small crouch, an
// even arc, a soft landing. Drawn frames play it where there are some; otherwise the still picture
// squashes and leans. Placed on the first one, he only drops onto it.
export function Hopper({ at, on, line, play, t, size, worn, pose }: { at: (step: number) => { x: number; y: number }; on: number; line: Timeline | null; play: Played['play']; t: SharedValue<number>; size: number; worn: readonly Gear[]; pose: 'mascotLookup' | 'mascotParty' }) {
  // Where he stands is plain layout, so a page that changes height moves him with his plate; only
  // the way there is animated, as the way still to go.
  const { x, y } = at(on)
  const hops = (line?.legs ?? []).flatMap((l) => {
    if (!l.hop) return []
    const [a, b] = [at(l.step), at(l.step + 1)]
    return [{ span: l.hop, dx: b.x - a.x, dy: b.y - a.y }]
  })
  const spans = hops.map((h) => h.span)
  const set = line ? hopSet(worn) : undefined
  const drawn = !!set
  const starts = set?.frames.map((f) => f.from) ?? []
  const first = line && play?.walk.kind === 'walk' ? at(play.walk.from) : { x, y }
  const arriving = line && play?.walk.kind === 'arrive'
  const style = useAnimatedStyle(() => {
    let dx = first.x - x
    let dy = first.y - y
    let wide = 1
    let tall = 1
    let lean = 0
    for (const hop of hops) {
      const k = through(t.value, hop.span)
      const air = through(k, [CROUCH, LAND])
      // Slow off the plate and onto the next one.
      const eased = air * air * (3 - 2 * air)
      dx += hop.dx * eased
      dy += hop.dy * eased - Math.sin(Math.PI * air) * HOP_HEIGHT
      // Drawn frames have their own crouch and lean.
      if (drawn) continue
      const crouch = bump(k, 0, CROUCH + 0.04)
      const stretch = bump(k, CROUCH, LAND)
      const land = bump(t.value, landing(hop.span), landing(hop.span) + SETTLE_MS)
      wide *= 1 + 0.06 * crouch - 0.03 * stretch + 0.05 * land
      tall *= 1 - 0.08 * crouch + 0.04 * stretch - 0.06 * land
      lean += Math.sign(hop.dx) * LEAN * stretch
    }
    const drop = arriving ? through(t.value, [0, 450]) : 1
    return {
      opacity: Math.min(1, drop * 2),
      transform: [
        { translateX: dx },
        { translateY: dy - 36 * (1 - drop) * (1 - drop) },
        { rotate: `${lean}deg` },
        { scaleX: wide },
        { scaleY: tall },
      ],
    }
  }, [x, y, first.x, first.y, line, arriving, drawn])
  return (
    // Everything turns and squashes about his feet.
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x, top: y, width: size, height: size, transformOrigin: '50% 94%' }, style]}>
      <HopLayer frame={-1} spans={drawn ? spans : []} starts={starts} t={t}><GearedMascot pose={pose} size={size} worn={worn} /></HopLayer>
      {set?.frames.map(({ source, from }, frame) => (
        <HopLayer key={frame} frame={frame} spans={spans} starts={starts} t={t} facing={hops.map((h) => turned(set, h.dx))}>
          {/* The still has its shadow drawn in; on the ground the frames get one, so it does not blink. */}
          {from < CROUCH || from >= LAND ? <FootShadow size={size} /> : null}
          <Image source={source} resizeMode="contain" fadeDuration={0} style={{ width: size, height: size }} {...HIDDEN} />
        </HopLayer>
      ))}
    </Animated.View>
  )
}

function FootShadow({ size }: { size: number }) {
  const oval = (wide: number, tall: number) => ({ position: 'absolute' as const, left: size * (0.5 - wide / 2), top: size * (0.925 - tall / 2), width: size * wide, height: size * tall, borderRadius: size, backgroundColor: 'rgba(4,0,12,0.09)' })
  return (
    <>
      <View style={oval(0.46, 0.065)} />
      <View style={oval(0.3, 0.04)} />
    </>
  )
}

/** One picture of him, all of them mounted: only the frame of the moment can be seen. */
function HopLayer({ frame, spans, starts, t, facing, children }: { frame: number; spans: readonly Span[]; starts: readonly number[]; t: SharedValue<number>; facing?: readonly number[]; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    // A plain loop: a worklet does not take a call on a value from outside it.
    let hop = -1
    for (let i = 0; i < spans.length && hop < 0; i++) if (t.value >= spans[i][0] && t.value < spans[i][1]) hop = i
    return { opacity: frameAt(t.value, spans, starts) === frame ? 1 : 0, transform: [{ scaleX: facing && hop >= 0 ? facing[hop] : 1 }] }
  }, [spans, starts, facing])
  return <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, style]}>{children}</Animated.View>
}
