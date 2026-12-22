import { useEffect, useId, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { workoutTitle,
  apiErrorMessage, uuidV4, useTranslation, type EditableWorkout, type Program,
} from '@lyftr/shared'
import { Alert, AppText, Sheet, SheetHead, interactive } from '../../ui'
import { client } from '../../../lib/lyftr'

export interface AddedDay { programId: number; programName: string; dayId: number }

// The workout's exercises as a new day of one of the programs: its working sets are the targets.
async function addDay(program: Program, workout: EditableWorkout): Promise<AddedDay> {
  const rows = workout.exercises.map((ex) => ({
    client_id: uuidV4(),
    exercise_id: ex.exercise_id,
    notes: ex.notes ?? '',
    rest_seconds: ex.rest_seconds,
    sets: ex.sets.filter((s) => !s.is_warmup).map((s) => ({
      target_reps: s.reps, target_weight: s.weight, target_duration: s.duration ?? 0, target_distance: s.distance ?? 0,
    })),
  }))
  const before = new Set((program.days ?? []).map((d) => d.id))
  const added = await client.programAPI.addDay(program.id, { client_id: uuidV4(), name: workoutTitle(workout) })
  const day = added.days.find((d) => !before.has(d.id)) ?? added.days[added.days.length - 1]
  const dayId = day.id!
  try {
    const filled = await client.programAPI.addExercises(program.id, dayId, { exercises: rows })
    const made = filled.days.find((d) => d.id === dayId)?.exercises ?? []
    const groups = workout.exercises.map((e) => e.superset_group ?? null)
    if (groups.some((g) => g !== null) && made.length === groups.length) {
      await client.programAPI.orderExercises(program.id, dayId, made.map((e, i) => ({ id: e.id!, superset_group: groups[i] })))
    }
  } catch (err) {
    // An empty day of that name would stand for nothing.
    await client.programAPI.removeDay(program.id, dayId).catch(() => {})
    throw err
  }
  return { programId: program.id, programName: program.name, dayId }
}

export function ProgramDaySheet({ open, workout, onClose, onAdded }: {
  open: boolean
  workout: EditableWorkout
  onClose: () => void
  onAdded: (day: AddedDay) => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const { height } = useWindowDimensions()
  const [programs, setPrograms] = useState<Program[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setError('')
    client.programAPI.list({ limit: 100 }).then(
      (rows) => setPrograms(rows ?? []),
      (cause) => setError(apiErrorMessage(cause, t('workouts.page.programsFailed'))),
    )
  }, [open, t])

  const pick = async (program: Program) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onAdded(await addDay(program, workout))
      onClose()
    } catch (cause) {
      setError(apiErrorMessage(cause, t('workouts.page.dayFailed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} labelledBy={titleId} width="sm">
      <SheetHead title={t('workouts.page.makeDay')} sub={workoutTitle(workout)} titleId={titleId} onClose={onClose} />
      <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerClassName="px-[22px]">
        {error ? <Alert variant="error" size="compact" className="mb-3">{error}</Alert> : null}
        {programs?.length === 0 ? <AppText variant="body" color="secondary">{t('workouts.page.noPrograms')}</AppText> : null}
        <View>
          {(programs ?? []).map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => { void pick(p) }}
              className={`min-h-14 justify-center py-2 active:opacity-60 ${busy ? 'opacity-40' : ''} ${interactive('hover:opacity-70', { inset: true })}`}
            >
              <AppText variant="bodySemibold">{p.name}</AppText>
              <AppText variant="caption">{t('workouts.page.days', { count: p.days?.length ?? 0 })}</AppText>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  )
}
