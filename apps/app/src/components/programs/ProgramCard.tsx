import { useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { Check, Edit2, MoreHorizontal, Play, Trash2 } from '../ui/icons'
import type { Program, ProgramDay } from '@lyftr/shared'
import { useAsyncAction,
  dayLabel, isDayStartable, programExerciseCount,
  todaysDay, useTranslation
} from '@lyftr/shared'
import { ActionSheet, AppText, CardActions, ConfirmSheet, IconButton, LinkCard, deleteAction, deleteConfirmProps, editAction } from '../ui'
import { PRESS } from '../ui/interaction'
import { client, useWorkoutSession } from '../../lib/lyftr'
import { startProgramDay } from '../../lib/startProgramDay'
import { DayPickerSheet, pickProgramDay } from './DayPickerSheet'

interface Props {
  program: Program
  onPress: () => void
  /** Called after a successful server delete — the screen reloads the list (web parity). */
  onDeleted: (id: number) => void
  /** Makes it the current program; absent when it is, or has nothing to do. */
  onMakeCurrent?: () => void
  /** The program as this week reads it, which is what Start starts. */
  week?: Program
}

// Active-session routes live in the workouts stack (start / active); cast to Href the
// same way the other cross-stack links do.
const startHref = '/workouts/start' as unknown as Href
const activeHref = '/workouts/active' as unknown as Href

// A program that is not today's, as a line: its name and what it holds, a filled Play button (the
// primary Start action), and Edit and Delete in the kebab (hover buttons on the web). Delete routes
// through the shared ConfirmSheet.
export function ProgramCard({ program, week = program, onPress, onDeleted, onMakeCurrent }: Props) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dayPickFor, setDayPickFor] = useState<Program | null>(null)

  const exCount = programExerciseCount(program)
  const dayCount = program.days?.length ?? 0
  const today = todaysDay(week)
  const summary = [
    t('train.days', { count: dayCount }),
    t('common.count.exercises', { count: exCount }),
    today && dayCount > 1 ? (today.is_rest_day ? t('programs.card.restToday') : dayLabel(today, today.order_index)) : '',
  ].filter(Boolean).join(', ')

  const beginSession = (day: ProgramDay) => {
    startProgramDay(week, day)
    setDayPickFor(null)
    router.navigate(activeHref)
  }

  // 1:1 with web: an existing session takes priority (resume/discard on the start
  // screen); otherwise seed a session from today's due day (or ask which day, for a
  // multi-workout-day program) and open it.
  const handleStart = () => {
    // navigate (not push): programs → workouts is a cross-tab jump; push corrupts the
    // native tab/back stack (the "can't get off the workout from a program" bug).
    if (useWorkoutSession.getState().session) { router.navigate(startHref); return }
    if (isDayStartable(today)) {
      beginSession(today)
      return
    }
    // Today's slot is a rest day (or unknown) — let them pick a day explicitly
    // instead of silently starting nothing. A program with zero workout days has
    // nothing to pick either, so fall back to the program detail page (web parity).
    pickProgramDay(week, (_p, day) => beginSession(day), setDayPickFor, () => router.push(`/programs/${program.id}`))
  }

  // The catch here just put the card back - "a failed delete quietly restores the
  // card" - which is indistinguishable from a tap that never registered. The
  // confirm stays up now and says why it did not work.
  const remove = useAsyncAction(async () => {
    await client.programAPI.delete(program.id)
    onDeleted(program.id)
  }, t('programs.deleteFailed'))

  const body = (
    <View className="min-w-0 flex-1">
      <AppText variant="subheading" className="text-[16.5px]">{program.name}</AppText>
      <AppText variant="caption" color="secondary" className="mt-0.5">{summary}</AppText>
    </View>
  )
  // Start is the card's primary action → a filled Play button on the row
  // (common workout-tracker pattern: 1-tap start from the list), kept out of the ⋮ menu.
  const startButton = (
    <IconButton
      icon={Play}
      label={t('programs.card.startNamed', { name: program.name })}
      variant="solid"
      size="sm"
      onPress={handleStart}
      disabled={remove.busy}
    />
  )
  const confirmSheet = (
    <ConfirmSheet
      {...deleteConfirmProps({ title: t('programs.deleteConfirmTitle'), name: program.name })}
      open={confirming}
      busy={remove.busy}
      error={remove.error}
      onConfirm={() => { void remove.run() }}
      onCancel={() => { setConfirming(false); remove.reset() }}
    />
  )
  const dayPicker = (
    <DayPickerSheet program={dayPickFor} onSelect={(_p, day) => beginSession(day)} onClose={() => setDayPickFor(null)} />
  )

  if (Platform.OS === 'web') {
    return (
      <View>
        <LinkCard
          plain
          href={`/programs/${program.id}`}
          onPress={onPress}
          label={program.name}
          actions={
            <>
              {startButton}
              <CardActions
                label={t('programs.card.optionsNamed', { name: program.name })}
                disabled={remove.busy}
                items={[
                  ...(onMakeCurrent ? [{ label: t('programs.current.make'), namedLabel: t('programs.current.makeNamed', { name: program.name }), icon: Check, onSelect: onMakeCurrent }] : []),
                  { label: t('common.edit'), namedLabel: t('programs.card.editNamed', { name: program.name }), icon: Edit2, onSelect: () => router.push(`/programs/${program.id}`) },
                  { label: t('common.delete'), namedLabel: t('programs.card.deleteNamed', { name: program.name }), icon: Trash2, destructive: true, onSelect: () => setConfirming(true) },
                ]}
              />
            </>
          }
        >
          {body}
        </LinkCard>
        {confirmSheet}
        {dayPicker}
      </View>
    )
  }

  return (
    <View>
      <View className="min-h-[60px] flex-row items-center gap-3">
        <Pressable accessibilityRole="button" accessibilityLabel={`${program.name}, ${summary}`} onPress={onPress} className={`min-h-[60px] min-w-0 flex-1 flex-row items-center ${PRESS.row}`}>
          {body}
        </Pressable>
        {startButton}
        <IconButton
          icon={MoreHorizontal}
          label={t('programs.card.optionsNamed', { name: program.name })}
          variant="ghost"
          size="sm"
          onPress={() => setMenuOpen(true)}
          disabled={remove.busy}
        />
      </View>

      <ActionSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        header={
          <View>
            <AppText variant="subheading" numberOfLines={1}>{program.name}</AppText>
            <AppText variant="caption" color="secondary" className="mt-0.5">{summary}</AppText>
          </View>
        }
        actions={[
          ...(onMakeCurrent ? [{ label: t('programs.current.make'), icon: Check, onPress: onMakeCurrent }] : []),
          editAction(() => router.push(`/programs/${program.id}`)),
          deleteAction(() => setConfirming(true)),
        ]}
      />

      {confirmSheet}

      {dayPicker}
    </View>
  )
}
