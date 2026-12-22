import { Pressable, Text, View } from 'react-native'
import { formatElapsed, useElapsedSeconds, useTranslation } from '@lyftr/shared'
import { WEB_BUTTON } from '../ui/interaction'

/** The workout's running time and set count, on one line. Its own component so the once-a-second tick
 *  re-renders these two words, not the whole gym screen. */
export function ElapsedClock({ startedAt, done, total, onJump }: {
  startedAt: string
  done: number
  total: number
  /** The set count opens the exercises, to jump to one. */
  onJump?: () => void
}) {
  const { t } = useTranslation()
  const time = formatElapsed(useElapsedSeconds(startedAt))
  return (
    <View testID="gym-clock" className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-2">
      {/* A timer is not a live region, so the label changing each second is not announced. */}
      <Text
        accessibilityRole="timer"
        accessibilityLabel={t('gym.elapsed', { time })}
        className="font-display text-xl leading-[22px] text-tx-primary"
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {time}
      </Text>
      <Pressable
        testID="gym-jump"
        onPress={onJump}
        disabled={!onJump}
        accessibilityRole={WEB_BUTTON}
        accessibilityLabel={`${t('workouts.active.setProgress', { done, total })}, ${t('gym.menu.allExercises')}`}
        className="min-h-11 min-w-11 justify-center active:opacity-60"
      >
        <Text numberOfLines={1} className="font-sans text-xs text-tx-muted" style={{ fontVariant: ['tabular-nums'] }}>
          {t('workouts.active.setProgress', { done, total })}
        </Text>
      </Pressable>
    </View>
  )
}
