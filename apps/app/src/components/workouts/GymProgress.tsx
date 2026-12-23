import { Text, View } from 'react-native'
import { formatElapsed, useElapsedSeconds, useTranslation } from '@lyftr/shared'

/** The workout's running time. Its own component so the once-a-second tick re-renders these words,
 *  not the whole gym screen. */
export function ElapsedClock({ startedAt }: { startedAt: string }) {
  const { t } = useTranslation()
  const time = formatElapsed(useElapsedSeconds(startedAt))
  return (
    <View testID="gym-clock" className="min-w-0 flex-1">
      {/* A timer is not a live region, so the label changing each second is not announced. */}
      <Text
        accessibilityRole="timer"
        accessibilityLabel={t('gym.elapsed', { time })}
        className="font-display text-lg leading-[22px] text-tx-primary"
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {time}
      </Text>
    </View>
  )
}
