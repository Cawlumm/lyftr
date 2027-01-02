import { Image, Pressable, Text, View } from 'react-native'
import { router, usePathname } from 'expo-router'
import { fmtClock, formatElapsed, formatElapsedShort, sessionTitle, useElapsedSeconds, useTranslation } from '@lyftr/shared'
import { useRestTimer } from '../../hooks/useRestTimer'
import { useWorkoutSession } from '../../lib/lyftr'
import { useClockStart } from '../../lib/useLookFirst'
import { AppText, Icon, interactive } from '../ui'
import { PRESS } from '../ui/interaction'
import { ChevronRight } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { BAR } from './barLayout'

const PLATE = {
  running: require('../../../assets/nav/dp-bright.webp'),
  resting: require('../../../assets/nav/dp-blue.webp'),
}
// The felt is the same in both themes, so what is written on it is too.
const INK = { running: '#0B1B33', resting: '#ffffff' }

// Back to the workout from any tab. Both layouts land on the active screen (Gym Mode draws its
// overlay there). navigate, not push: push stacks a second active screen on a workouts stack mid-task.
function useLiveWorkout() {
  const name = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : null))
  const openGym = useWorkoutSession((s) => s.openGym)
  const pathname = usePathname()
  return {
    // Not on the workout itself, which is what it leads to.
    name: pathname === '/workouts/active' ? null : name,
    open: () => {
      openGym()
      router.navigate('/workouts/active')
    },
  }
}

// The clock is read here and not by the bar, so a tick redraws this alone.
function useClock(format: (seconds: number) => string) {
  const { t } = useTranslation()
  const elapsed = useElapsedSeconds(useClockStart())
  const { active, paused, done, left } = useRestTimer()
  if (!active) return { resting: false, clock: format(elapsed), word: null, short: null }
  const word = done ? t('workouts.rest.label.over') : paused ? t('workouts.rest.label.paused') : t('nav.session.rest')
  // `short`: what goes on the small plate.
  return { resting: true, clock: done ? format(elapsed) : fmtClock(left), word, short: done ? t('nav.session.over') : word }
}

function Plate({ name, open }: { name: string; open: () => void }) {
  const { t } = useTranslation()
  const { resting, clock, word, short } = useClock(formatElapsedShort)
  const look = resting ? 'resting' : 'running'
  return (
    <Pressable
      testID="live-workout"
      accessibilityRole="button"
      accessibilityLabel={t(resting ? 'nav.session.backResting' : 'nav.session.back', { name, time: clock, word })}
      onPress={open}
      style={{ width: BAR.plate, height: BAR.plate }}
      className={`items-center justify-center rounded-full ${PRESS.control} ${interactive('hover:opacity-90')}`}
    >
      <Image source={PLATE[look]} style={{ position: 'absolute', width: BAR.plate, height: BAR.plate }} />
      <Text maxFontSizeMultiplier={1} numberOfLines={1} className="font-display" style={{ color: INK[look], fontSize: 19, lineHeight: 21, fontVariant: ['tabular-nums'] }}>{clock}</Text>
      <Text maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} className="font-sans-bold" style={{ color: INK[look], fontSize: 10.5, lineHeight: 13, maxWidth: BAR.plate - 10 }}>{short ?? t('nav.session.plate')}</Text>
    </Pressable>
  )
}

// The wide window's sidebar has room for a line with the name in it.
function Line({ name, open }: { name: string; open: () => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { resting, clock, word } = useClock(formatElapsed)
  return (
    <Pressable
      testID="live-workout"
      accessibilityRole="button"
      accessibilityLabel={t(resting ? 'nav.session.backResting' : 'nav.session.back', { name, time: clock, word })}
      onPress={open}
      className={`mb-3 min-h-14 flex-row items-center gap-2.5 rounded-full border border-surface-border bg-surface-base pl-2 pr-3 ${PRESS.control} ${interactive('hover:bg-surface-muted')}`}
    >
      <Image source={PLATE[resting ? 'resting' : 'running']} style={{ width: 38, height: 38 }} />
      <View className="min-w-0 flex-1">
        <AppText variant="subheading" numberOfLines={1}>{name}</AppText>
        {word ? <AppText variant="caption" numberOfLines={1}>{word}</AppText> : null}
      </View>
      <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>{clock}</AppText>
      <Icon icon={ChevronRight} size="md" color={colors.txSecondary} />
    </Pressable>
  )
}

/** The running workout in the bar (a plate) or the sidebar (a line); nothing without one. */
export function LiveWorkout({ as }: { as: 'plate' | 'line' }) {
  const { name, open } = useLiveWorkout()
  if (name === null) return null
  return as === 'plate' ? <Plate name={name} open={open} /> : <Line name={name} open={open} />
}
