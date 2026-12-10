import { useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { AlertCircle, ChevronRight, Clock, Cloud, CloudOff, Dumbbell, Edit2, MoreVertical, Route, Trash2, TrendingUp } from '../ui/icons'
import { useAsyncAction, calcVolume, displayVolume, formatDistance, workoutDistance, type Workout, workoutDay, formatDay, formatNumber, useTranslation } from '@lyftr/shared'
import { ActionSheet, AppText, Card, CardActions, ConfirmSheet, IconButton, LinkCard, deleteAction, deleteConfirmProps, editAction } from '../ui'
import { useTheme } from '../../theme/useTheme'
import { semanticInk } from '../../theme/theme'
import { client } from '../../lib/lyftr'
import { ExerciseImage } from './ExerciseImage'

interface Props {
  workout: Workout
  /** Display unit short label ('lb' | 'kg') — volume converts from server lbs. */
  unit: string
  onPress: () => void
  /** Called after a successful server delete — the screen reloads the list (web parity). */
  onDeleted: (id: number) => void
  /** A workout that is only on this phone: the same row with a status icon after its name; a tap
   *  or its menu opens its own actions. `label` is what assistive tech reads; the icon alone is drawn. */
  status?: { kind: 'pending' | 'rejected' | 'elsewhere'; label: string; onPress: () => void }
}

// Purpose-built card (richer than ListRow): thumbnail, name/date/meta lines, chevron
// AND a kebab (⋮) menu. Mirrors the web card's mobile kebab → options (Edit / Delete);
// the menu is a native ActionSheet and Delete routes through the shared ConfirmSheet.
export function WorkoutCard({ workout, unit, onPress, onDeleted, status }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [confirming, setConfirming] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const durationMin = Math.round(workout.duration / 60)
  const first = workout.exercises?.[0]
  const firstPhoto = first ? { exerciseId: first.exercise_id, photoId: first.exercise?.photo_id } : undefined
  // The meta line has ~3 items competing for one row next to the trash/chevron
  // gutter — compact big volumes ("18.7k") so nothing truncates or wraps.
  const compact = (n: number) =>
    n >= 10000 ? `${formatNumber(n / 1000, { decimals: 1 })}k` : formatNumber(n, { decimals: 0, grouped: true })
  const totalVolume = displayVolume(calcVolume(workout), unit)
  const distanceM = workoutDistance(workout)

  const exerciseCount = t('common.count.exercises', { count: workout.exercises?.length || 0 })
  const headerMeta = [
    formatDay(workoutDay(workout), 'monthDayYear'),
    ...(durationMin > 0 ? [t('workouts.card.minutes', { minutes: durationMin })] : []),
    exerciseCount,
  ].join(' · ')

  // The catch here just put the card back - "a failed delete quietly restores the
  // card" - which is indistinguishable from a tap that never registered. The
  // confirm stays up now and says why it did not work.
  const remove = useAsyncAction(async () => {
    await client.workoutAPI.delete(workout.id)
    onDeleted(workout.id)
  }, t('workouts.deleteFailed'))

  const distanceMeta = (
    <View className="flex-row items-center gap-1">
      <Route size={12} color={colors.txMuted} />
      <AppText variant="caption" color="muted" numberOfLines={1}>{formatDistance(distanceM, unit)}</AppText>
    </View>
  )

  const body = (
    <>
      <ExerciseImage url={workout.exercises?.[0]?.exercise?.image_url} photo={firstPhoto} />
      <View className="flex-1">
        {status ? (
          <View className="flex-row items-center gap-1.5">
            <AppText variant="subheading" numberOfLines={1} className="shrink">{workout.name}</AppText>
            <StatusIcon kind={status.kind} />
          </View>
        ) : (
          <AppText variant="subheading" numberOfLines={1}>{workout.name}</AppText>
        )}
        {/* Two balanced meta lines instead of one overloaded row: date + duration,
            then exercises + volume — three items on one line truncated at 390pt. */}
        <View className="flex-row items-center gap-x-2 mt-0.5">
          <AppText variant="caption" color="muted" numberOfLines={1}>
            {formatDay(workoutDay(workout), 'monthDayYear')}
          </AppText>
          {durationMin > 0 && (
            <>
              <AppText variant="caption" color="muted">·</AppText>
              <View className="flex-row items-center gap-1">
                <Clock size={12} color={colors.txMuted} />
                <AppText variant="caption" color="muted">{t('workouts.card.minutes', { minutes: durationMin })}</AppText>
              </View>
            </>
          )}
        </View>
        <View className="flex-row items-center gap-x-2 mt-0.5">
          {/* Dumbbell = exercises (shared icon taxonomy with ProgramCard + both detail strips). */}
          <View className="flex-row items-center gap-1">
            <Dumbbell size={12} color={colors.txMuted} />
            <AppText variant="caption" color="muted" numberOfLines={1}>
              {exerciseCount}
            </AppText>
          </View>
          {totalVolume > 0 && (
            <>
              <AppText variant="caption" color="muted">·</AppText>
              <View className="flex-row items-center gap-1">
                <TrendingUp size={12} color={colors.txMuted} />
                <AppText variant="caption" color="muted" numberOfLines={1}>
                  {compact(totalVolume)} {unit}
                </AppText>
              </View>
            </>
          )}
          {distanceM > 0 && totalVolume === 0 && (
            <>
              <AppText variant="caption" color="muted">·</AppText>
              {distanceMeta}
            </>
          )}
        </View>
        {distanceM > 0 && totalVolume > 0 && <View className="flex-row items-center mt-0.5">{distanceMeta}</View>}
      </View>
    </>
  )
  const confirmSheet = (
    <ConfirmSheet
      {...deleteConfirmProps({ title: t('workouts.deleteConfirmTitle'), name: workout.name })}
      open={confirming}
      busy={remove.busy}
      error={remove.error}
      onConfirm={() => { void remove.run() }}
      onCancel={() => { setConfirming(false); remove.reset() }}
    />
  )

  if (status) {
    // The row's tap is laid over the card and its menu sits above as a sibling, as LinkCard
    // does: a button inside a button is invalid on the web.
    return (
      <Card className="flex-row items-center gap-3 rounded-2xl">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${workout.name}, ${status.label}`}
          onPress={status.onPress}
          style={StyleSheet.absoluteFill}
          className="rounded-2xl active:bg-surface-muted/40"
        />
        <View style={{ pointerEvents: 'none' }} className="flex-1 flex-row items-center gap-3">
          {body}
        </View>
        <IconButton
          icon={MoreVertical}
          label={t('workouts.card.optionsNamed', { name: workout.name })}
          variant="ghost"
          size="sm"
          onPress={status.onPress}
        />
        <View style={{ pointerEvents: 'none' }}>
          <ChevronRight size={16} color={colors.txMuted} />
        </View>
      </Card>
    )
  }

  if (Platform.OS === 'web') {
    return (
      <View>
        <LinkCard
          href={`/workouts/${workout.id}`}
          onPress={onPress}
          label={workout.name}
          actions={
            <CardActions
              label={t('workouts.card.optionsNamed', { name: workout.name })}
              disabled={remove.busy}
              items={[
                { label: t('common.edit'), namedLabel: t('workouts.card.editNamed', { name: workout.name }), icon: Edit2, onSelect: () => router.push(`/workouts/${workout.id}/edit`) },
                { label: t('common.delete'), namedLabel: t('workouts.card.deleteNamed', { name: workout.name }), icon: Trash2, destructive: true, onSelect: () => setConfirming(true) },
              ]}
            />
          }
        >
          {body}
        </LinkCard>
        {confirmSheet}
      </View>
    )
  }

  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="active:scale-[0.99]">
      <Card className="flex-row items-center gap-3 rounded-2xl">
        {body}
        {/* Kebab (⋮) options menu — the native pattern other apps use. A muted glyph
            keeps the row reading as tap-to-open media; the ActionSheet holds Edit +
            Delete, and Delete still routes through the ConfirmSheet. */}
        <IconButton
          icon={MoreVertical}
          label={t('workouts.card.optionsNamed', { name: workout.name })}
          variant="ghost"
          size="sm"
          onPress={() => setMenuOpen(true)}
          disabled={remove.busy}
        />
        <ChevronRight size={16} color={colors.txMuted} />
      </Card>

      <ActionSheet
        open={menuOpen}
        layout="row"
        onClose={() => setMenuOpen(false)}
        // Rich header: a preview of the workout being acted on (thumbnail + meta),
        // so the sheet isn't a bare pair of buttons.
        header={
          <View className="flex-row items-center gap-3">
            <ExerciseImage url={workout.exercises?.[0]?.exercise?.image_url} photo={firstPhoto} size="hero" />
            <View className="flex-1">
              <AppText variant="subheading" numberOfLines={1}>{workout.name}</AppText>
              <AppText variant="caption" color="muted" numberOfLines={1} className="mt-0.5">
                {headerMeta}
              </AppText>
              {totalVolume > 0 ? (
                <View className="mt-1.5 flex-row items-center gap-1">
                  <TrendingUp size={12} color={colors.txMuted} />
                  <AppText variant="caption" color="muted">{t('workouts.card.totalVolume', { amount: compact(totalVolume), unit })}</AppText>
                </View>
              ) : null}
              {distanceM > 0 ? (
                <View className="mt-1.5 flex-row items-center gap-1">
                  <Route size={12} color={colors.txMuted} />
                  <AppText variant="caption" color="muted">{formatDistance(distanceM, unit)}</AppText>
                </View>
              ) : null}
            </View>
          </View>
        }
        actions={[
          editAction(() => router.push(`/workouts/${workout.id}/edit`)),
          deleteAction(() => setConfirming(true)),
        ]}
      />

      {confirmSheet}
    </Pressable>
  )
}

// Icon only, one shape per state so they read apart without colour: a crossed cloud waits to
// upload, an alert mark was refused, a plain cloud waits for another server.
function StatusIcon({ kind }: { kind: 'pending' | 'rejected' | 'elsewhere' }) {
  const { colors, isDark } = useTheme()
  const Glyph = kind === 'rejected' ? AlertCircle : kind === 'elsewhere' ? Cloud : CloudOff
  return (
    <View testID={`workout-status-${kind}`} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Glyph size={15} color={kind === 'rejected' ? semanticInk[isDark ? 'dark' : 'light'].error : colors.txMuted} />
    </View>
  )
}
