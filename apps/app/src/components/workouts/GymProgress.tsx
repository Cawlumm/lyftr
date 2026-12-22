import { Text, View } from 'react-native'
import { formatElapsed, useElapsedSeconds, useTranslation } from '@lyftr/shared'

/** The workout's running time and set count, on one line. Its own component so the once-a-second tick
 *  re-renders these two words, not the whole gym screen. */
export function ElapsedClock({ startedAt, done, total }: { startedAt: string; done: number; total: number }) {
  const { t } = useTranslation()
  const time = formatElapsed(useElapsedSeconds(startedAt))
  return (
    <View testID="gym-clock" className="min-w-0 flex-1 flex-row flex-wrap items-baseline gap-x-2">
      {/* A timer is not a live region, so the label changing each second is not announced. */}
      <Text
        accessibilityRole="timer"
        accessibilityLabel={t('gym.elapsed', { time })}
        className="font-display text-xl leading-[22px] text-tx-primary"
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {time}
      </Text>
      <Text numberOfLines={1} className="font-sans text-xs text-tx-muted" style={{ fontVariant: ['tabular-nums'] }}>
        {t('workouts.active.setProgress', { done, total })}
      </Text>
    </View>
  )
}
