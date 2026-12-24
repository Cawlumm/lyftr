import { Text, View } from 'react-native'
import { fmtClock, formatElapsed, useElapsedSeconds, useTranslation } from '@lyftr/shared'
import { useRestTimer } from '../../hooks/useRestTimer'
import { useOwnKeys, usePadState, type Pad } from '../ui/Pad'

/** The workout's running time. Its own component so the once-a-second tick re-renders these words,
 *  not the whole gym screen. */
export function ElapsedClock({ startedAt, pad }: { startedAt: string; /** While its keys cover the rest line, a running rest says its time here. */ pad?: Pad }) {
  const { t } = useTranslation()
  const own = useOwnKeys()
  const up = usePadState(pad, (s) => s.at != null) && own
  const rest = useRestTimer()
  const resting = up && rest.active && !rest.done
  const elapsed = formatElapsed(useElapsedSeconds(startedAt))
  const time = resting ? t('gym.plate.restNext', { time: fmtClock(rest.left) }) : elapsed
  return (
    <View testID="gym-clock" className="min-w-0 flex-1">
      {/* A timer is not a live region, so the label changing each second is not announced. */}
      <Text
        accessibilityRole="timer"
        accessibilityLabel={resting ? undefined : t('gym.elapsed', { time })}
        className="font-display text-lg leading-[22px] text-tx-primary"
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {time}
      </Text>
    </View>
  )
}
