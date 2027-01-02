import { useEffect, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import {
  addDays, dayLabel, dayOfWorkout, dayToInstant, dayToLocalDate, defaultWorkoutName, nextPlannedDay, setInputs, todayStr,
  trackingTypeOf, useAsyncAction, useTranslation, uuidV4, type EditDay, type Exercise, type Program, type ProgramDay, type Workout,
} from '@lyftr/shared'
import { Alert, AppText, DateInput, PageHeader, Screen } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { BookOpen, Plus, type LucideIcon } from '../ui/icons'
import { NumberLine } from '../ui/NumberLine'
import type { NumberRule } from '../ui/numberRule'
import { PadFoot, usePad } from '../ui/Pad'
import { useTabBarInset } from '../shell/barLayout'
import { client, lastTimesNow, useSettingsStore } from '../../lib/lyftr'
import { ExercisePicker } from './ExercisePicker'
import { ProgramPicker } from './ProgramPicker'
import { BarRow, IconRow } from './StartRows'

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
  const barInset = useTabBarInset()
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const [day, setDay] = useState(() => addDays(todayStr(), -1))
  const [minutes, setMinutes] = useState('45')
  const pad = usePad(['minutes'])
  const [programs, setPrograms] = useState<Program[]>([])
  const [recent, setRecent] = useState<Workout[]>([])
  const [picking, setPicking] = useState<'program' | 'exercises' | null>(null)
  // One id for each thing sent: the same again after a lost answer saves nothing twice, and any edit
  // is another thing, or the server would answer with the first version (failing-requests.md).
  const ids = useRef(new Map<string, string>())

  useEffect(() => {
    void fetchSettings()
    // Either list may fail: "nothing" and the programs' own picker are still there.
    client.programAPI.list({ limit: 100 }).then((rows) => setPrograms(rows ?? []), () => {})
    client.workoutAPI.list({ limit: 20 }).then((rows) => setRecent(rows ?? []), () => {})
  }, [fetchSettings])

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))

  const save = useAsyncAction(async (source: Source) => {
    const body = {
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
    }
    const sent = JSON.stringify(body)
    const id = ids.current.get(sent) ?? uuidV4()
    ids.current.set(sent, id)
    const made = await client.workoutAPI.create({ ...body, client_id: id })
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
    void save.run({ name: defaultWorkoutName(dayToLocalDate(day)), exercises: rows })
  }

  const next = nextPlannedDay(programs, [])
  const last = recent.filter((w, i) => (w.exercises ?? []).length && recent.findIndex((o) => o.name === w.name) === i).slice(0, LAST)
  const working = (source: Source) => source.exercises.map((e) => e.sets.length).filter((n) => n > 0)

  const start = (key: string, label: string, source: Source) => (
    <BarRow key={key} label={label} groups={working(source)} disabled={save.busy} onPress={() => { void save.run(source) }} />
  )
  const other = (icon: LucideIcon, label: string, onPress: () => void) => <IconRow icon={icon} label={label} disabled={save.busy} onPress={onPress} />
  const pickProgram = () => setPicking('program')
  const pickExercises = () => setPicking('exercises')
  const closePicker = () => setPicking(null)

  return (
    <Screen maxWidth="medium">
      <ScrollView style={edgeBleed.style} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + barInset }}>
        <View className="mb-3">
          <PageHeader back={{ onPress: goBack, label: t('common.goBack') }} title={t('workouts.past.title')} />
        </View>
        {save.error ? <Alert variant="error" size="compact" className="mb-3">{save.error}</Alert> : null}
        <DateInput label={t('workouts.form.date')} value={day} onChange={setDay} maximumDate={new Date()} />
        <NumberLine rule={MINUTES} value={minutes} onChange={setMinutes} name={t('workouts.form.duration')} unit={t('workouts.detail.minutesUnit')} pad={pad} id="minutes" size={32} flush />
        <AppText variant="heading" className="mt-4">{t('workouts.past.startFrom')}</AppText>
        {next ? start(`d${next.day.id}`, t('workouts.past.planned', { name: dayLabel(next.day, next.day.order_index) }), fromDay(next.day, dayLabel(next.day, next.day.order_index))) : null}
        {last.map((w) => start(`w${w.id}`, t('workouts.past.lastTime', { name: w.name }), dayOfWorkout(w)))}
        {programs.length ? other(BookOpen, t('workouts.past.programDay'), pickProgram) : null}
        {other(Plus, t('workouts.past.nothing'), pickExercises)}
      </ScrollView>
      <View style={{ marginBottom: barInset }}><PadFoot pad={pad} onlyTyping className="pb-2" /></View>

      {picking === 'program' ? (
        <ProgramPicker
          title={t('workouts.past.programDay')}
          onClose={closePicker}
          onSelect={(_program, picked) => { closePicker(); void save.run(fromDay(picked, dayLabel(picked, picked.order_index))) }}
        />
      ) : null}
      {picking === 'exercises' ? <ExercisePicker place={day} selectedIds={[]} onSelect={(e) => chosen([e])} onSelectMany={chosen} onClose={closePicker} /> : null}
    </Screen>
  )
}
