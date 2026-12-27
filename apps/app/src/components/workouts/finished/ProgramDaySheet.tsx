import { useEffect, useId, useRef, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { workoutTitle,
  apiErrorMessage, dayOfWorkout, uuidV4, useTranslation, type EditableWorkout, type Program,
} from '@lyftr/shared'
import { Alert, AppText, Sheet, SheetHead, interactive } from '../../ui'
import { client } from '../../../lib/lyftr'

export interface AddedDay { programId: number; programName: string; dayId: number }

interface Ids { day: string; rows: string[] }

// The workout's exercises as a new day of one of the programs: its working sets are the targets.
// The same ids for as long as the sheet is open, so a press after a lost answer fills the day the
// first one made rather than making a second.
async function addDay(program: Program, workout: EditableWorkout, ids: Ids): Promise<AddedDay> {
  const rows = dayOfWorkout(workout).exercises.map((ex, i) => ({
    client_id: ids.rows[i] ??= uuidV4(),
    exercise_id: ex.exercise_id,
    notes: ex.notes,
    rest_seconds: ex.rest_seconds,
    sets: ex.sets.map(({ target_reps, target_weight, target_duration, target_distance }) => ({ target_reps, target_weight, target_duration, target_distance })),
  }))
  const before = new Set((program.days ?? []).map((d) => d.id))
  const added = await client.programAPI.addDay(program.id, { client_id: ids.day, name: workout.name })
  // An id already used adds nothing, and the answer then names no day: it is read.
  const day = added.days.find((d) => !before.has(d.id))
    ?? (await client.programAPI.get(program.id)).days.find((d) => d.client_id === ids.day)
  const dayId = day!.id!
  try {
    const filled = await client.programAPI.addExercises(program.id, dayId, { exercises: rows })
    const made = filled.days.find((d) => d.id === dayId)?.exercises ?? []
    const groups = workout.exercises.map((e) => e.superset_group ?? null)
    if (groups.some((g) => g !== null) && made.length === groups.length) {
      await client.programAPI.orderExercises(program.id, dayId, made.map((e, i) => ({ id: e.id!, superset_group: groups[i] })))
    }
  } catch (err) {
    // An empty day of that name would stand for nothing. Its id is used up with it.
    await client.programAPI.removeDay(program.id, dayId).then(() => { ids.day = uuidV4(); ids.rows.length = 0 }, () => {})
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
  const ids = useRef(new Map<number, Ids>())

  useEffect(() => {
    if (!open) return
    ids.current.clear()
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
      const mine = ids.current.get(program.id) ?? { day: uuidV4(), rows: [] }
      ids.current.set(program.id, mine)
      onAdded(await addDay(program, workout, mine))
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
