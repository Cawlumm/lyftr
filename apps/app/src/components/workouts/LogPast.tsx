import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import {
  addDays, dayLabel, dayOfWorkout, dayToInstant, dayToLocalDate, defaultWorkoutName, nextPlannedDay, setInputs, todayStr,
  trackingTypeOf, useAsyncAction, useTranslation, uuidV4, type EditDay, type Exercise, type Program, type ProgramDay, type Workout,
} from '@lyftr/shared'
import { Alert, AppText, DateInput, IconButton, Screen, interactive } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { ArrowLeft, BookOpen, ChevronRight, Plus, type LucideIcon } from '../ui/icons'
import { NumberLine } from '../ui/NumberLine'
import type { NumberRule } from '../ui/numberLine'
import { useTabBarInset } from '../shell/barLayout'
import { client, lastTimesNow, useSettingsStore } from '../../lib/lyftr'
import { useTheme } from '../../theme/useTheme'
import { ExercisePicker } from './ExercisePicker'
import { LoadedBar } from './finished/LoadedBar'
import { ProgramPicker } from './ProgramPicker'

const MINUTES: NumberRule = { step: 5, min: 0, max: 1440, mode: 'numeric' }
const LAST = 3

// Where the new workout's exercises come from, in the shape of a program day.
type Source = Pick<EditDay, 'name' | 'exercises'>

const fromDay = (day: ProgramDay, name: string): Source => ({
  name,
  exercises: (day.exercises ?? []).map((ex, i) => ({ ...ex, key: `${i}`, sets: (ex.sets ?? []).map((s, j) => ({ ...s, key: `${i}.${j}` })) })),
})

/** A workout already done: the day, how long, and what to start from. It opens as a finished workout. */
export function LogPast() {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const barInset = useTabBarInset()
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const [day, setDay] = useState(() => addDays(todayStr(), -1))
  const [minutes, setMinutes] = useState('45')
  const [typing, setTyping] = useState(false)
  const [programs, setPrograms] = useState<Program[]>([])
  const [recent, setRecent] = useState<Workout[]>([])
  const [picking, setPicking] = useState<'program' | 'exercises' | null>(null)
  // One id for each thing picked: the same pick again after a lost answer saves nothing twice.
  const ids = useRef(new Map<string, string>())

  useEffect(() => {
    void fetchSettings()
    // Either list may fail: "nothing" and the programs' own picker are still there.
    client.programAPI.list({ limit: 100 }).then((rows) => setPrograms(rows ?? []), () => {})
    client.workoutAPI.list({ limit: 20 }).then((rows) => setRecent(rows ?? []), () => {})
  }, [fetchSettings])

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))

  const save = useAsyncAction(async (key: string, source: Source) => {
    const id = ids.current.get(key) ?? uuidV4()
    ids.current.set(key, id)
    const made = await client.workoutAPI.create({
      client_id: id,
      name: source.name,
      notes: '',
      duration: Math.round(Number(minutes) || 0) * 60,
      started_at: dayToInstant(day),
      exercises: source.exercises.map((ex) => ({
        exercise_id: ex.exercise_id,
        notes: ex.notes ?? '',
        rest_seconds: ex.rest_seconds ?? settings.rest_seconds_default ?? 90,
        superset_group: ex.superset_group ?? null,
        sets: ex.sets.map((s, i) => ({ set_number: i + 1, reps: s.target_reps, weight: s.target_weight, duration: s.target_duration ?? 0, distance: s.target_distance ?? 0 })),
      })),
    })
    router.replace(`/workouts/${made.id}` as Href)
  }, t('workouts.form.createFailed'))

  // The picked exercises as last time, or with one set to fill in.
  const chosen = (exercises: Exercise[]) => {
    setPicking(null)
    const rows = exercises.map((exercise) => {
      const last = lastTimesNow()[exercise.id]?.sets
      const sets = last?.length ? last : [{ reps: setInputs(trackingTypeOf(exercise)).reps ? 10 : 0, weight: 0, duration: 0, distance: 0 }]
      return {
        key: `${exercise.id}`, exercise_id: exercise.id, exercise, superset_group: null,
        sets: sets.map((s, i) => ({ key: `${i}`, set_number: i + 1, target_reps: s.reps, target_weight: s.weight, target_duration: s.duration, target_distance: s.distance })),
      }
    })
    void save.run(`x${exercises.map((e) => e.id).join()}`, { name: defaultWorkoutName(dayToLocalDate(day)), exercises: rows })
  }

  const next = nextPlannedDay(programs, [])
  const last = recent.filter((w, i) => (w.exercises ?? []).length && recent.findIndex((o) => o.name === w.name) === i).slice(0, LAST)
  const working = (source: Source) => source.exercises.map((e) => e.sets.length).filter((n) => n > 0)

  const start = (key: string, label: string, source: Source) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      disabled={save.busy}
      onPress={() => { void save.run(key, source) }}
      className={`min-h-[68px] flex-row items-center gap-2 border-b border-surface-border py-1 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
    >
      <View className="min-w-0 flex-1">
        <AppText variant="subheading">{label}</AppText>
        <LoadedBar small groups={working(source)} />
      </View>
      <ChevronRight size={17} color={colors.txMuted} />
    </Pressable>
  )
  const other = (icon: LucideIcon, label: string, onPress: () => void) => {
    const Glyph = icon
    return (
      <Pressable
        accessibilityRole="button"
        disabled={save.busy}
        onPress={onPress}
        className={`min-h-14 flex-row items-center gap-3 border-b border-surface-border active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
      >
        <Glyph size={20} color={accent} />
        <AppText variant="bodySemibold" className="min-w-0 flex-1">{label}</AppText>
        <ChevronRight size={17} color={colors.txMuted} />
      </Pressable>
    )
  }
  const pickProgram = () => setPicking('program')
  const pickExercises = () => setPicking('exercises')
  const closePicker = () => setPicking(null)

  return (
    <Screen maxWidth="medium">
      <View className="flex-row items-center pt-2">
        <View className="-ml-2">
          <IconButton icon={ArrowLeft} label={t('common.goBack')} onPress={goBack} variant="ghost" size="md" />
        </View>
      </View>
      <ScrollView style={edgeBleed.style} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + barInset }}>
        <AppText variant="display" headingLevel={1} className="mb-3 font-display text-[30px] leading-[35px]">{t('workouts.past.title')}</AppText>
        {save.error ? <Alert variant="error" size="compact" className="mb-3">{save.error}</Alert> : null}
        <DateInput label={t('workouts.form.date')} value={day} onChange={setDay} maximumDate={new Date()} />
        <NumberLine rule={MINUTES} value={minutes} onChange={setMinutes} name={t('workouts.form.duration')} unit={t('workouts.detail.minutesUnit')} typing={typing} onTypingChange={setTyping} size={32} />
        <AppText variant="heading" className="mt-4">{t('workouts.past.startFrom')}</AppText>
        {next ? start(`d${next.day.id}`, t('workouts.past.planned', { name: dayLabel(next.day, next.day.order_index) }), fromDay(next.day, dayLabel(next.day, next.day.order_index))) : null}
        {last.map((w) => start(`w${w.id}`, t('workouts.past.lastTime', { name: w.name }), dayOfWorkout(w)))}
        {programs.length ? other(BookOpen, t('workouts.past.programDay'), pickProgram) : null}
        {other(Plus, t('workouts.past.nothing'), pickExercises)}
      </ScrollView>

      {picking === 'program' ? (
        <ProgramPicker
          title={t('workouts.past.programDay')}
          onClose={closePicker}
          onSelect={(_program, picked) => { closePicker(); void save.run(`d${picked.id}`, fromDay(picked, dayLabel(picked, picked.order_index))) }}
        />
      ) : null}
      {picking === 'exercises' ? <ExercisePicker selectedIds={[]} onSelect={(e) => chosen([e])} onSelectMany={chosen} onClose={closePicker} /> : null}
    </Screen>
  )
}
