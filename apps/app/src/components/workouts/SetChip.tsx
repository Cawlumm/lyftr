import { View } from 'react-native'
import { formatRpe, formatSet, useTranslation, type Set as WorkoutSet } from '@lyftr/shared'
import { AppText } from '../ui'

// One logged set on the workout detail, written by the fields it holds. A warm-up gets a "W"
// badge and a spoken label, never a colour alone, and is never drawn as the best set.
export function SetChip({ set, isBest, unit, distanceUnit }: { set: WorkoutSet; isBest: boolean; unit: string; distanceUnit?: string }) {
  const { t } = useTranslation()
  const text = formatSet(set, { unit, distanceUnit, t })
  const warmup = !!set.is_warmup
  const best = isBest && !warmup
  const rpe = set.rpe ? t('workouts.set.rpeValue', { value: formatRpe(set.rpe) }) : ''
  const spoken = [warmup ? t('workouts.set.warmup') : '', text, rpe].filter(Boolean).join(', ')
  return (
    // Web's ring-1 → a real border; non-best chips get a plain border so both
    // states are the same size (RN borders take layout space, rings don't).
    <View
      accessible={warmup || rpe ? true : undefined}
      accessibilityLabel={warmup || rpe ? spoken : undefined}
      className={`flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-lg ${
        best ? 'bg-brand-500/15 border border-brand-500/25' : 'bg-surface-muted border border-surface-border'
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
      {rpe ? <AppText variant="caption" color="secondary" style={{ fontVariant: ['tabular-nums'] }}>{rpe}</AppText> : null}
    </View>
  )
}
