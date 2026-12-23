import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import { fmtClock, useTranslation } from '@lyftr/shared'
import { useWorkoutSession } from '../../../lib/lyftr'
import { useRestTimer } from '../../../hooks/useRestTimer'
import { WEB_BUTTON } from '../../ui/interaction'
import { useTheme } from '../../../theme/useTheme'
import { PLATE } from '../../ui/objects/hues'
import { useRunningSeconds } from './useRunningSeconds'
import { RimMarks } from './SetPlate'

// The rest has one place of one height, so nothing under or over it moves when one starts or ends.
// Its own leaf: the once-a-second tick re-renders these few lines and nothing else.
export function RestStrip({ next, small, off, onLength }: {
  next: number
  small: boolean
  /** This exercise has no rest; the line still says so, or it could not be given one. */
  off?: boolean
  /** While no rest runs, the line is the way to this exercise's rest. */
  onLength?: () => void
}) {
  const { t } = useTranslation()
  const { isDark, brand, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const { active, paused, done, left } = useRestTimer()
  const adjustRest = useWorkoutSession((s) => s.adjustRest)
  const clearRest = useWorkoutSession((s) => s.clearRest)
  const pauseRest = useWorkoutSession((s) => s.pauseRest)
  const resumeRest = useWorkoutSession((s) => s.resumeRest)
  const narrow = useWindowDimensions().width < 360
  const idle = next > 0 ? t('gym.plate.restNext', { time: fmtClock(next) }) : off ? t('workouts.howTo.restOff') : ''

  const button = (label: string, text: string, onPress: () => void, color: string, wide = false) => (
    <Pressable onPress={onPress} accessibilityRole={WEB_BUTTON} accessibilityLabel={label} className={`h-11 items-center justify-center rounded-xl active:opacity-60 ${wide ? 'min-w-[44px] items-end' : narrow ? 'min-w-[44px]' : 'min-w-14'}`}>
      <Text maxFontSizeMultiplier={1.6} className="font-sans-bold text-base" style={{ color, fontVariant: ['tabular-nums'] }}>{text}</Text>
    </Pressable>
  )

  return (
    <View testID="gym-rest-strip" className="flex-row items-center" style={{ height: small ? 50 : 60 }}>
      {active && !done ? (
        <>
          {/* The clock stands in the middle of the page, over the main button: both ends take the same. */}
          <View className="flex-1" />
          {button(t('workouts.rest.shorten'), '−15', () => adjustRest(-15), ink.quiet)}
          <Pressable
            onPress={paused ? resumeRest : pauseRest}
            accessibilityRole={WEB_BUTTON}
            accessibilityLabel={t(paused ? 'workouts.rest.resume' : 'workouts.rest.pause')}
            accessibilityValue={{ text: fmtClock(left) }}
            className={`h-full items-center justify-center active:opacity-60 ${narrow ? 'min-w-[96px]' : 'min-w-[122px]'}`}
          >
            <Text testID="gym-rest-clock" maxFontSizeMultiplier={1.1} className="font-display" style={{ fontSize: small ? 36 : 46, color: !paused && left <= 10 ? brand.warning : ink.text, opacity: paused ? 0.5 : 1, fontVariant: ['tabular-nums'] }}>
              {fmtClock(left)}
            </Text>
          </Pressable>
          {button(t('workouts.rest.extend'), '+15', () => adjustRest(15), ink.quiet)}
          <View className="flex-1 flex-row justify-end">{button(t('workouts.rest.skip'), t('workouts.rest.skip'), clearRest, accent, true)}</View>
        </>
      ) : (
        <Pressable
          testID="gym-rest-line"
          disabled={!onLength || !idle}
          onPress={onLength}
          accessibilityRole={onLength && idle ? WEB_BUTTON : undefined}
          accessibilityHint={onLength && idle ? t('workouts.howTo.restHint') : undefined}
          className="h-full flex-1 items-center justify-center active:opacity-60"
        >
          <Text maxFontSizeMultiplier={1.6} numberOfLines={2} className="text-center font-sans-semibold text-[15px]" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>
            {done ? t('gym.plate.rested') : idle}
          </Text>
        </Pressable>
      )}
    </View>
  )
}

// Sixty marks on the rim: they go out one by one while resting, and fill as a hold runs.
export function Rim({ holdSince, holdBase, holdTarget }: { holdSince?: number; holdBase?: number; holdTarget?: number }) {
  const { active, done, left } = useRestTimer()
  const duration = useWorkoutSession((s) => s.restDurationSec)
  const held = useRunningSeconds(holdSince, holdBase)
  if (holdSince != null) return holdTarget ? <RimMarks share={Math.min(1, held / holdTarget)} filling /> : null
  if (!active || done || !duration) return null
  return <RimMarks share={Math.min(1, left / duration)} filling={false} />
}
