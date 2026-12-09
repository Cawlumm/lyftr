import { View } from 'react-native'
import { formatSet, useTranslation, type Set as WorkoutSet } from '@lyftr/shared'
import { AppText } from '../ui'

// One logged set on the workout detail, written by the fields it holds. A warm-up gets a "W"
// badge and a spoken label, never a colour alone, and is never drawn as the best set.
export function SetChip({ set, isBest, unit }: { set: WorkoutSet; isBest: boolean; unit: string }) {
  const { t } = useTranslation()
  const text = formatSet(set, { unit, t })
  const warmup = !!set.is_warmup
  const best = isBest && !warmup
  return (
    // Web's ring-1 → a real border; non-best chips get border-transparent so both
    // states are the same size (RN borders take layout space, rings don't).
    <View
      accessible={warmup ? true : undefined}
      accessibilityLabel={warmup ? `${t('workouts.set.warmup')}, ${text}` : undefined}
      className={`flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-lg ${
        best ? 'bg-brand-500/15 border border-brand-500/25' : 'bg-surface-raised border border-transparent'
      }`}
    >
      {warmup ? (
        <AppText variant="caption" color="muted" style={{ fontWeight: '700' }}>{t('workouts.set.warmupShort')}</AppText>
      ) : null}
      <AppText
        variant="caption"
        color={best ? 'brand' : 'secondary'}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {text}
      </AppText>
    </View>
  )
}
