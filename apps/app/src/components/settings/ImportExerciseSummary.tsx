import { Pressable, View } from 'react-native'
import { formatNumber, reviewCounts, useTranslation, type ReviewChoices } from '@lyftr/shared'
import { AppText, Card, ProportionBar, TOUCH_MIN } from '../ui'
import { interactive } from '../ui/interaction'

export type ExerciseGroup = 'needs' | 'created' | 'matched'

// Literal class strings so Tailwind sees them.
const DOT: Record<ExerciseGroup, string> = { matched: 'bg-success-500', created: 'bg-brand-500', needs: 'bg-warning-500' }
const TONE = { matched: 'success', created: 'info', needs: 'warning' } as const

// How the file's exercise names split: one bar for the proportions and three counts under it,
// each a button that takes the reader to its group. The bar is decoration; the counts say it.
export function ImportExerciseSummary({ choices, onJump }: { choices: ReviewChoices; onJump: (group: ExerciseGroup) => void }) {
  const { t } = useTranslation()
  const counts = reviewCounts(choices)
  const items: { group: ExerciseGroup; count: number }[] = [
    { group: 'matched', count: counts.matched },
    { group: 'created', count: counts.created },
    { group: 'needs', count: counts.needs },
  ]
  return (
    <Card className="gap-3">
      <ProportionBar segments={items.map((i) => ({ tone: TONE[i.group], amount: i.count }))} />
      <View className="flex-row">
        {items.map((i, idx) => {
          const label = t(`settings.data.import.exercises.counts.${i.group}`)
          return (
            <Pressable
              key={i.group}
              accessibilityRole="button"
              accessibilityLabel={`${formatNumber(i.count, { grouped: true })} ${label}`}
              onPress={() => onJump(i.group)}
              disabled={i.count === 0}
              style={{ minHeight: TOUCH_MIN }}
              className={`min-w-0 flex-1 justify-center ${idx > 0 ? 'border-l border-surface-border pl-3' : ''} ${i.count === 0 ? '' : 'active:opacity-70'} ${interactive('hover:bg-surface-muted', { disabled: i.count === 0 })}`}
            >
              <View className="flex-row items-center gap-1.5">
                <View className={`h-2 w-2 rounded-full ${DOT[i.group]}`} />
                <AppText variant="numeric" className="text-[22px] leading-[26px]">{formatNumber(i.count, { grouped: true })}</AppText>
              </View>
              <AppText variant="caption" color="secondary" className="font-sans-semibold">{label}</AppText>
            </Pressable>
          )
        })}
      </View>
    </Card>
  )
}
