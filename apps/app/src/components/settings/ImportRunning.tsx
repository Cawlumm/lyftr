import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { countParams, formatDay, formatNumber, palette, useTranslation } from '@lyftr/shared'
import { Alert, AppText, Card, IconTile, SR_ONLY } from '../ui'
import { FileText } from '../ui/icons'
import { useMotion } from '../../lib/useMotion'
import { AMBIENT, EASING } from '../../theme/motion'
import { useTheme } from '../../theme/useTheme'

// How much of the track the moving piece covers.
const PIECE = 0.35

// There is no real progress to show (one request, up to three minutes), so the bar only says
// "still working". It sweeps; under reduced motion it holds still.
export function IndeterminateBar() {
  const { reduced } = useMotion()
  const [w, setW] = useState(0)
  const t = useSharedValue(0)
  useEffect(() => {
    if (reduced) {
      t.value = 0
      return
    }
    if (!w) return
    t.value = withRepeat(withTiming(1, { duration: AMBIENT.loadingCycle, easing: EASING.standard }), -1, true)
    return () => cancelAnimation(t)
  }, [w, t, reduced])
  const piece = w * PIECE
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: t.value * (w - piece) }] }))
  return (
    <View
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      {/* Inline colour: a Reanimated View takes no className on web. */}
      <Animated.View style={[{ height: '100%', borderRadius: 999, backgroundColor: palette.brand[500], width: piece, marginLeft: reduced ? (w - piece) / 2 : 0 }, move]} />
    </View>
  )
}

// From a start timestamp, not a count of ticks: a backgrounded app stops its timers, and a
// counter would resume behind the real time.
function useElapsed() {
  const since = useRef(Date.now())
  const [now, setNow] = useState(since.current)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return Math.max(0, Math.floor((now - since.current) / 1000))
}

const pad = (n: number) => (n < 10 ? `${formatNumber(0)}${formatNumber(n)}` : formatNumber(n))

// What the page shows while the import request is out: the file, an honest wait (no invented
// percentage), and the time so far. The clock is silent for a screen reader but for one polite
// line a minute.
export function ImportRunning({ name, workouts, firstDate, lastDate, leaveNote = false }: { name: string; workouts: number; firstDate: string; lastDate: string; leaveNote?: boolean }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const elapsed = useElapsed()
  const minutes = Math.floor(elapsed / 60)
  const range = firstDate
    ? t('settings.data.import.summary.range', { from: formatDay(firstDate, 'monthDayYear'), to: formatDay(lastDate, 'monthDayYear') })
    : null
  return (
    <View className="gap-8">
      {leaveNote ? <Alert variant="warning" size="compact">{t('settings.data.import.importing.leaveNote')}</Alert> : null}
      <Card className="flex-row items-center gap-3">
        <IconTile icon={FileText} />
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold" numberOfLines={1}>{name}</AppText>
          <AppText variant="caption" color="secondary">
            {[t('settings.data.import.summary.workouts', countParams(workouts)), range].filter(Boolean).join(' · ')}
          </AppText>
        </View>
      </Card>
      <View className="items-center gap-4 px-2 py-6">
        <View className="h-16 w-16 items-center justify-center rounded-full bg-brand-500/10">
          <ActivityIndicator size="large" color={accent} />
        </View>
        <AppText variant="heading" headingLevel={2} className="text-center text-[22px]">{t('settings.data.import.importing.title', countParams(workouts))}</AppText>
        <AppText variant="body" color="secondary" className="text-center">{t('settings.data.import.importing.body')}</AppText>
        <IndeterminateBar />
        <AppText variant="caption" color="secondary" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {t('settings.data.import.importing.elapsed', { time: `${formatNumber(minutes)}:${pad(elapsed % 60)}` })}
        </AppText>
        <AppText style={SR_ONLY} accessibilityLiveRegion="polite" role="status">
          {minutes >= 1 ? t('settings.data.import.importing.elapsedAnnounce', { minutes }) : ''}
        </AppText>
      </View>
    </View>
  )
}
