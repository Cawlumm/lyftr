import { View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation, type DailyStats, type WeightLog, type Workout } from '@lyftr/shared'
import { AppText, Card, ListRow } from '../ui'
import { BookOpen, ChevronRight, Play, Scale, type LucideIcon } from '../ui/icons'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'

// A new account: nothing logged anywhere. Home loads every workout it shows (limit 84), today's
// food and the latest weigh-ins, so an empty answer from all three is a true "nothing yet".
// A read that failed says nothing about the account, so it never counts as empty.
export function isFirstRun(s: {
  workouts: Workout[]
  food: DailyStats
  weightLogs: WeightLog[]
  foodMissing: boolean
  weightMissing: boolean
  pendingCount: number
  hasSession: boolean
}): boolean {
  // A queued first workout or a live one is already the start of the account.
  if (s.foodMissing || s.weightMissing || s.pendingCount > 0 || s.hasSession) return false
  const { food } = s
  const noFood = food.total_calories === 0 && food.total_protein === 0 && food.total_carbs === 0 && food.total_fat === 0
  return s.workouts.length === 0 && noFood && s.weightLogs.length === 0
}

function StartRow({ icon: RowIcon, title, subtitle, last, onPress }: {
  icon: LucideIcon; title: string; subtitle: string; last?: boolean; onPress: () => void
}) {
  const { accent, colors } = useTheme()
  return (
    <ListRow
      className={last ? 'border-b-0 pb-0' : ''}
      onPress={() => { haptic.select(); onPress() }}
      primary={
        <View className="flex-row items-center gap-3">
          <View className="h-10 w-10 items-center justify-center rounded-xl border border-brand-500/20 bg-brand-500/10">
            <RowIcon size={18} color={accent} />
          </View>
          <View className="min-w-0 flex-1">
            <AppText variant="subheading">{title}</AppText>
            <AppText variant="caption" color="muted">{subtitle}</AppText>
          </View>
        </View>
      }
      right={<ChevronRight size={16} color={colors.txMuted} />}
    />
  )
}

export function GetStartedCard({ onLogWeight }: { onLogWeight: () => void }) {
  const { t } = useTranslation()
  return (
    <Card>
      <AppText variant="heading">{t('home.getStarted.title')}</AppText>
      <AppText variant="caption" color="muted" className="mb-1 mt-0.5">{t('home.getStarted.subtitle')}</AppText>
      <StartRow icon={Play} title={t('home.getStarted.workout.title')} subtitle={t('home.getStarted.workout.hint')} onPress={() => router.navigate('/workouts/start')} />
      <StartRow icon={BookOpen} title={t('home.getStarted.program.title')} subtitle={t('home.getStarted.program.hint')} onPress={() => router.navigate('/programs')} />
      <StartRow icon={Scale} title={t('home.getStarted.weight.title')} subtitle={t('home.getStarted.weight.hint')} onPress={onLogWeight} last />
    </Card>
  )
}
