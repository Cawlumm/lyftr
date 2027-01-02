// A step passed, or the goal reached: dark, the gold plate, three numbers and what is next. Also the
// screen for a thing earned for him.
import { useEffect, useState, type ReactNode } from 'react'
import { Platform, Share, useWindowDimensions, View } from 'react-native'
import Animated, { FadeIn, FadeInDown, FadeInUp, ZoomIn } from 'react-native-reanimated'
import { StatusBar } from 'expo-status-bar'
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg'
import { useTranslation } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, Button } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { GoalPage, QuietLink, useCountUp } from './bits'
import { CYAN, GOLD, LILAC, NAVY } from './colors'
import { EARNED_POSE, GearedMascot } from './gear'
import type { Gear } from './rewards'
import type { Play } from '../mascot'
import { GoalPlate } from './GoalArt'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'

const AS_DRAWN = 'userSpaceOnUse' as const

export interface Stat { label: string; value: number; say: (n: number) => string }

function Rays({ size }: { size: number }) {
  return (
    <View className="absolute left-0 right-0 items-center overflow-hidden" style={{ top: 0 }} pointerEvents="none" {...HIDDEN}>
      <Svg width={size} height={size} viewBox="-350 -350 700 700">
        <Defs>
          <RadialGradient id="goal-glow"><Stop offset="0" stopColor={GOLD} stopOpacity={0.5} /><Stop offset="1" stopColor={GOLD} stopOpacity={0} /></RadialGradient>
          {/* The rays fade out before the drawing ends, so no edge of it shows. */}
          <RadialGradient id="goal-ray" cx="0" cy="0" r="350" fx="0" fy="0" gradientUnits={AS_DRAWN}><Stop offset="0.3" stopColor={GOLD} stopOpacity={0.32} /><Stop offset="1" stopColor={GOLD} stopOpacity={0} /></RadialGradient>
        </Defs>
        <G>{Array.from({ length: 12 }, (_, i) => <Path key={i} d="M0 0L-42 -420L42 -420Z" fill="url(#goal-ray)" transform={`rotate(${i * 30 + 8})`} />)}</G>
        <Circle r={220} fill="url(#goal-glow)" />
      </Svg>
    </View>
  )
}

function Tile({ stat, color }: { stat: Stat; color: string }) {
  const value = useCountUp(stat.value)
  return (
    <View accessible accessibilityLabel={`${stat.label}: ${stat.say(stat.value)}`} className="flex-1 rounded-[18px] p-[3px]" style={{ backgroundColor: color }}>
      <AppText variant="subheading" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="pt-0.5 text-center text-[12.5px] leading-[17px]" style={{ color: '#0f172a' }} {...HIDDEN}>{stat.label}</AppText>
      <View className="mt-1 flex-1 items-center justify-center rounded-[15px] px-0.5 py-3" style={{ backgroundColor: NAVY }} {...HIDDEN}>
        <AppText variant="display" role="none" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-center text-[22px] leading-[27px]" style={{ color: '#ffffff' }}>{stat.say(value)}</AppText>
      </View>
    </View>
  )
}

/** The dark page both wins stand on. */
function Stage({ testID, picture, children, foot }: { testID: string; picture: ReactNode; children: ReactNode; foot: ReactNode }) {
  const { width } = useWindowDimensions()
  useEffect(() => { haptic.success() }, [])
  return (
    <GoalPage testID={testID} color={NAVY} foot={foot}>
      <StatusBar style="light" />
      <Rays size={Math.min(width, 460) * 1.5} />
      <View className="flex-1 justify-center gap-4 px-5 pb-4">
        {picture}
        {children}
      </View>
    </GoalPage>
  )
}

/** undefined where there is nothing to share with. */
function useShare(title: string, name: string): (() => void) | undefined {
  const { t } = useTranslation()
  const web = Platform.OS === 'web'
  if (web && !(typeof navigator !== 'undefined' && !!navigator.share)) return undefined
  const message = t('goals.passed.shareText', { title, name })
  return () => { (web ? navigator.share({ text: message }) : Share.share({ message })).catch(() => {}) }
}

// He cheers once, when he is there to be seen.
function useCheer(afterMs: number): Play | null {
  const [play, setPlay] = useState<Play | null>(null)
  useEffect(() => {
    const timer = setTimeout(() => setPlay({ move: 'cheer', key: 'won' }), afterMs)
    return () => clearTimeout(timer)
  }, [afterMs])
  return play
}

const BARE: readonly Gear[] = []

export function Passed({ title, sub, stats, put, onPut, stay, onStay }: {
  title: string; sub: string; stats: readonly Stat[]; put: string; onPut: () => void; stay?: string; onStay?: () => void
}) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  // On a short phone he gives way to the numbers, which longer words push under the button.
  const size = Math.min(300, width * 0.77, height * (height < 640 ? 0.28 : 0.36))
  const share = useShare(title, sub)
  const cheer = useCheer(350)
  return (
    <Stage testID="goal-passed" picture={<View className="items-center"><GearedMascot pose="mascotWin" size={size} worn={BARE} play={cheer} /></View>}
      foot={(
        <View className="gap-1">
          <Button size="pill" onNight title={put} onPress={onPut} />
          <View className="flex-row flex-wrap justify-center gap-x-4">
            {stay && onStay ? <QuietLink title={stay} onPress={onStay} color="#ffffff" underline={false} /> : null}
            {share ? <QuietLink title={t('goals.passed.share')} onPress={share} color="#ffffff" underline={false} /> : null}
          </View>
        </View>
      )}>
      <View className="gap-3">
        <AppText variant="display" headingLevel={1} className="text-center text-[40px] leading-[48px]" style={{ color: GOLD }}>{title}</AppText>
        <AppText variant="bodySemibold" className="text-center text-[17px] leading-[24px]" style={{ color: '#ffffff' }}>{sub}</AppText>
      </View>
      <View className="flex-row items-stretch gap-2.5">
        {stats.map((stat, i) => <Tile key={stat.label} stat={stat} color={[CYAN, GOLD, LILAC][i % 3]} />)}
      </View>
    </Stage>
  )
}

/** A thing for him: one button puts it on, one passes. */
export function Earned({ picture, name, line, onPutOn, onNotNow }: { picture: ReactNode; name: string; line: string; onPutOn: () => void; onNotNow: () => void }) {
  const { t } = useTranslation()
  return (
    <Stage testID="goal-earned" picture={<View className="items-center">{picture}</View>}
      foot={(
        <View className="gap-1">
          <Button size="pill" onNight title={t('goals.gear.putOn')} onPress={onPutOn} />
          <QuietLink title={t('goals.gear.notNow')} onPress={onNotNow} color="#ffffff" underline={false} />
        </View>
      )}>
      <View className="gap-3">
        <AppText variant="display" headingLevel={1} className="text-center text-[36px] leading-[43px]" style={{ color: GOLD }}>{name}</AppText>
        <AppText variant="bodySemibold" className="text-center text-[17px] leading-[24px]" style={{ color: '#ffffff' }}>{line}</AppText>
      </View>
    </Stage>
  )
}

const MEDAL: readonly Gear[] = ['medal']

/** The goal itself, the page the whole plan is for: the gold plate lands, he stands on it with his medal on,
 *  then the number, then the way back. With reduced motion all of it is there at once. */
export function Reached({ goal, title, sub, best, put, onPut }: { goal: Goal; title: string; sub: string; best: Stat; put: string; onPut: () => void }) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const { reduced } = useMotion()
  const share = useShare(title, sub)
  const cheer = useCheer(1200)
  const size = Math.min(240, width * 0.6, height * 0.28)
  const come = <T,>(animation: T) => (reduced ? undefined : animation)
  return (
    <Stage testID="goal-reached"
      picture={(
        <View className="items-center" {...HIDDEN}>
          <Animated.View entering={come(FadeInUp.delay(400).duration(380))} style={{ marginBottom: -size * 0.14, zIndex: 1 }}>
            <GearedMascot pose={EARNED_POSE} size={size} worn={MEDAL} play={cheer} />
          </Animated.View>
          <Animated.View entering={come(FadeInDown.duration(380))}><GoalPlate width={size} mark={goal === 'pullup' ? '1' : '10'} /></Animated.View>
        </View>
      )}
      foot={(
        <Animated.View entering={come(FadeIn.delay(1100).duration(250))}>
          <View className="gap-1">
            <Button size="pill" onNight title={put} onPress={onPut} />
            {share ? <QuietLink title={t('goals.passed.share')} onPress={share} color="#ffffff" underline={false} /> : null}
          </View>
        </Animated.View>
      )}>
      <View className="gap-2">
        <AppText variant="display" headingLevel={1} className="text-center text-[40px] leading-[48px]" style={{ color: GOLD }}>{title}</AppText>
        <AppText variant="bodySemibold" className="text-center text-[17px] leading-[24px]" style={{ color: '#ffffff' }}>{sub}</AppText>
      </View>
      <Animated.View entering={come(ZoomIn.delay(800).duration(300))}>
        <View accessible accessibilityLabel={`${best.label}: ${best.say(best.value)}`} className="items-center">
          <AppText variant="display" role="none" maxFontSizeMultiplier={1.2} className="text-center text-[76px] leading-[90px]" style={{ color: '#ffffff' }} {...HIDDEN}>{best.say(best.value)}</AppText>
          <AppText variant="bodySemibold" className="text-center" style={{ color: LILAC }} {...HIDDEN}>{best.label}</AppText>
        </View>
      </Animated.View>
    </Stage>
  )
}
