import { useEffect } from 'react'
import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import { fmtClock, useTranslation } from '@lyftr/shared'
import { useWorkoutSession } from '../../../lib/lyftr'
import { useRestTimer } from '../../../hooks/useRestTimer'
import { RestBuddy } from './RestBuddy'
import { WEB_BUTTON } from '../../ui/interaction'
import { useTheme } from '../../../theme/useTheme'
import { semanticInk } from '../../../theme/theme'
import { PLATE } from '../../ui/objects/hues'
import { useRunningSeconds } from './useRunningSeconds'
import { RimMarks } from './SetPlate'
import { useGymMotion } from './moments'

const PULSE_IN_MS = 300
const PULSE_OUT_MS = 900
// The rest last said to be over: a screen reader hears each once, however often the strip comes back.
let saidFor: number | null = null

/** What stands in the line while a superset goes straight on, or before its rest. */
export interface Then { text: string; label: string }

// The running rest, "Rest is over", or the quiet line. Its own leaf: the once-a-second tick
// re-renders these few lines and nothing else.
export function RestStrip({ next, small, big, off, onLength, then, upNext, overWords, announce }: {
  next: number
  small: boolean
  /** The clock is the page's one number: larger, and what cuts the rest short is the page's own button. */
  big?: boolean
  /** This exercise has no rest; the line still says so, or it could not be given one. */
  off?: boolean
  /** While no rest runs, the line is the way to this exercise's rest. */
  onLength?: () => void
  then?: Then | null
  /** After an exercise's last set: what the rest leads to. */
  upNext?: string
  /** What there is to do now that the rest is over. */
  overWords: string
  announce: (message: string) => void
}) {
  const { t } = useTranslation()
  const { isDark, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const { active, paused, done, left } = useRestTimer()
  const adjustRest = useWorkoutSession((s) => s.adjustRest)
  const clearRest = useWorkoutSession((s) => s.clearRest)
  const pauseRest = useWorkoutSession((s) => s.pauseRest)
  const resumeRest = useWorkoutSession((s) => s.resumeRest)
  const unseen = useWorkoutSession((s) => s.restUnseen)
  const seeRest = useWorkoutSession((s) => s.seeRest)
  const { width, fontScale } = useWindowDimensions()
  // Each side of the centred clock has what the page leaves beside 220 of clock and ±15. A longer word
  // for Skip than that (or a narrow phone) and the row is spread instead: the word is never broken.
  const skip = t('workouts.rest.skip')
  const narrow = width < 360
  const spread = narrow || skip.length * 0.58 * 14 * Math.min(fontScale, 1.6) > (width - 40 - 220) / 2
  // Mid-round in a superset no rest follows: the line says who does.
  const straight = !!then && !next
  const idle = straight ? then.text : next > 0 ? t('gym.plate.restNext', { time: fmtClock(next) }) : off ? t('workouts.howTo.restOff') : ''
  const lengthable = !!onLength && !!idle && !straight
  // This is the workout screen: a rest that ran out while the app was closed is on it now.
  useEffect(() => { if (unseen) seeRest() }, [unseen, seeRest])
  useEffect(() => {
    const endsAt = useWorkoutSession.getState().restEndsAt
    if (!done || saidFor === endsAt) return
    saidFor = endsAt
    announce([t('gym.plate.restOver'), overWords].filter(Boolean).join('. '))
    // Once as it runs out, whatever the words become after.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done])

  const button = (label: string, text: string, onPress: () => void, color: string, wide = false) => (
    <Pressable onPress={onPress} accessibilityRole={WEB_BUTTON} accessibilityLabel={label} className={`h-[44px] items-center justify-center rounded-xl active:opacity-60 ${wide ? 'min-w-[44px] items-end' : spread ? 'min-w-[44px]' : 'min-w-14'}`}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.6} className="font-sans-bold text-base" style={{ color, fontVariant: ['tabular-nums'] }}>{text}</Text>
    </Pressable>
  )

  const running = active && !done
  return (
    <View testID="gym-rest-strip" className="h-full justify-center">
      {running ? (
        <>
          <View className={`flex-row items-center ${spread ? 'justify-between' : ''}`}>
            {/* The clock stands in the middle of the page, over the main button: both ends take the same.
                The narrowest phones have no room for that: at large text Skip ran into +15. */}
            {spread ? null : <View className="flex-1">{upNext ? null : <RestBuddy left={left} />}</View>}
            {button(t('workouts.rest.shorten'), '−15', () => adjustRest(-15), ink.quiet)}
            <Pressable
              onPress={paused ? resumeRest : pauseRest}
              accessibilityRole={WEB_BUTTON}
              accessibilityLabel={t(paused ? 'workouts.rest.resume' : 'workouts.rest.pause')}
              accessibilityValue={{ text: fmtClock(left) }}
              className={`min-h-[44px] items-center justify-center active:opacity-60 ${spread ? 'min-w-[96px]' : 'min-w-[122px]'}`}
            >
              <Text testID="gym-rest-clock" maxFontSizeMultiplier={1.1} className="font-display" style={{ fontSize: big ? 80 : small || upNext ? 36 : 42, color: !paused && left <= 10 ? semanticInk[isDark ? 'dark' : 'light'].warning : ink.text, opacity: paused ? 0.5 : 1, fontVariant: ['tabular-nums'] }}>
                {fmtClock(left)}
              </Text>
            </Pressable>
            {button(t('workouts.rest.extend'), '+15', () => adjustRest(15), ink.quiet)}
            {big ? (spread ? null : <View className="flex-1" />) : <View testID="gym-rest-skip" className={`flex-row justify-end ${spread ? 'shrink-0' : 'flex-1'}`}>{button(skip, skip, clearRest, accent, true)}</View>}
          </View>
          {/* A countdown alone does not say what it counts. */}
          <View className="flex-row justify-center gap-2">
            <Text maxFontSizeMultiplier={1.4} className="font-sans-bold text-sm" style={{ color: ink.quiet }}>{t('gym.plate.resting')}</Text>
            {upNext ? <Text testID="gym-rest-next" numberOfLines={1} maxFontSizeMultiplier={1.4} className="shrink font-sans-semibold text-sm" style={{ color: ink.quiet }}>{upNext}</Text> : null}
          </View>
        </>
      ) : done ? (
        <View testID="gym-rest-over" className="items-center">
          {spread ? null : <RestBuddy left={0} done />}
          <Text maxFontSizeMultiplier={1.2} className={`text-center font-display ${narrow ? 'text-xl' : 'text-2xl'}`} style={{ color: ink.text }}>{t('gym.plate.restOver')}</Text>
          {overWords ? <Text numberOfLines={1} maxFontSizeMultiplier={1.4} className="text-center font-sans-semibold text-[15px]" style={{ color: ink.quiet }}>{overWords}</Text> : null}
        </View>
      ) : (
        <Pressable
          testID="gym-rest-line"
          disabled={!lengthable}
          onPress={onLength}
          accessibilityRole={lengthable ? WEB_BUTTON : undefined}
          accessibilityHint={lengthable ? t('workouts.howTo.restHint') : undefined}
          className="min-h-[44px] items-center justify-center active:opacity-60"
        >
          <Text testID={then ? 'gym-superset-then' : undefined} accessibilityLabel={then?.label} maxFontSizeMultiplier={1.6} numberOfLines={2} className="text-center font-sans-semibold text-[15px]" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>
            {idle}
          </Text>
        </Pressable>
      )}
    </View>
  )
}

// The rim's one calm pulse as a rest runs out.
function RestOverRim() {
  const { less } = useGymMotion()
  const seen = useSharedValue(0)
  useEffect(() => {
    if (!less) seen.value = withSequence(withTiming(1, { duration: PULSE_IN_MS }), withTiming(0, { duration: PULSE_OUT_MS }))
    // Once, as it runs out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ opacity: seen.value }))
  if (less) return null
  return (
    <Animated.View testID="gym-rim-over" pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, style]}>
      <RimMarks share={1} filling />
    </Animated.View>
  )
}

// Sixty marks on the rim: they go out one by one while resting, and fill as a hold runs.
export function Rim({ holdSince, holdBase, holdTarget }: { holdSince?: number; holdBase?: number; holdTarget?: number }) {
  const { active, done, left } = useRestTimer()
  const duration = useWorkoutSession((s) => s.restDurationSec)
  const held = useRunningSeconds(holdSince, holdBase)
  if (holdSince != null) return holdTarget ? <RimMarks share={Math.min(1, held / holdTarget)} filling /> : null
  if (!active || !duration) return null
  if (done) return <RestOverRim />
  return <RimMarks share={Math.min(1, left / duration)} filling={false} />
}
