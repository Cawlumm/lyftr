import { useId, useState } from 'react'
import { View } from 'react-native'
import { shortExerciseName, workoutTitle, useTranslation, workoutDay, movedToDay, todayStr, dayToLocalDate, type EditableWorkout, type WorkoutChange } from '@lyftr/shared'
import { DateInput, Sheet, SheetHead } from '../../ui'
import { NumberLine } from '../../ui/NumberLine'
import { numberRule, type NumberRule } from '../../ui/numberRule'
import { orAway, PadFoot, PadScroll, usePad, useFoot } from '../../ui/Pad'
import { TextSheet } from '../../ui/TextSheet'
import { useKept } from './useKept'

type Info = Extract<WorkoutChange, { t: 'info' }>['patch']

export type Detail = 'name' | 'note' | 'when' | { ex: string; line: 'rest' | 'note' }
type ExercisePatch = Extract<WorkoutChange, { t: 'exercise' }>['patch']

// The note's own form, and the rule of a rest.
const NOTE = 'note'
const REST = numberRule('rest')
const MINUTES: NumberRule = { step: 1, min: 0, max: 1440, mode: 'numeric' }

interface Props {
  detail: Detail | null
  workout: EditableWorkout
  onClose: () => void
  onChange: (patch: Info) => void
  onExercise: (ex: string, patch: ExercisePatch) => void
}

/** The name, the note, or the day and length: each saved as its sheet closes. */
export function DetailSheet({ detail, ...rest }: Props) {
  const [kept, opening] = useKept(detail)
  if (!kept) return null
  const open = !!detail
  if (typeof kept !== 'string') {
    return kept.line === 'rest'
      ? <RestForm key={opening} open={open} at={kept.ex} {...rest} />
      : <TextForm key={opening} open={open} field={NOTE} at={kept.ex} {...rest} />
  }
  return kept === 'when'
    ? <WhenForm key={opening} open={open} {...rest} />
    : <TextForm key={opening} open={open} field={kept} {...rest} />
}

type FormProps = Omit<Props, 'detail'> & { open: boolean }

// `at`: the exercise whose note it is; the workout's own without it.
function TextForm({ open, field, at, workout, onClose, onChange, onExercise }: FormProps & { field: 'name' | 'note'; at?: string }) {
  const { t } = useTranslation()
  const exercise = at ? workout.exercises.find((e) => e.key === at) : undefined
  return (
    <TextSheet
      open={open}
      title={field === 'name' ? t('workouts.form.name') : t('common.notes')}
      sub={shortExerciseName(exercise?.exercise?.name ?? '')}
      value={field === 'name' ? workoutTitle(workout) : (at ? exercise?.notes : workout.notes) ?? ''}
      required={field === 'name' ? t('workouts.form.errors.nameRequired') : undefined}
      multiline={field === 'note'}
      onSave={(next) => {
        if (at) onExercise(at, { notes: next })
        else onChange(field === 'name' ? { name: next } : { notes: next })
      }}
      onClose={onClose}
    />
  )
}

function WhenForm({ open, workout, onClose, onChange }: FormProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const [day, setDay] = useState(() => workoutDay(workout))
  const [minutes, setMinutes] = useState(() => String(Math.round(workout.duration / 60)))
  const pad = usePad(['minutes'])
  const typing = useFoot(pad).away
  const done = () => {
    const patch: Info = {}
    if (day !== workoutDay(workout)) patch.started_at = movedToDay(workout, day)
    if (Number(minutes) !== Math.round(workout.duration / 60)) patch.duration = Math.round(Number(minutes) || 0) * 60
    if (Object.keys(patch).length) onChange(patch)
    onClose()
  }
  // A workout recorded further east can stand after this device's today.
  const today = dayToLocalDate(day > todayStr() ? day : todayStr())
  return (
    <Sheet open={open} onClose={orAway(pad, done)} labelledBy={titleId}>
      <SheetHead title={t('workouts.page.when')} titleId={titleId} onClose={typing ? undefined : done} closeLabel={t('common.done')} />
      <PadScroll pad={pad} keyboardShouldPersistTaps="handled">
        <View className="px-[22px] pb-3 pt-2">
          <DateInput label={t('workouts.form.date')} value={day} onChange={setDay} maximumDate={today} />
        </View>
        <NumberLine
          rule={MINUTES}
          value={minutes}
          onChange={setMinutes}
          name={t('workouts.form.duration')}
          unit={t('workouts.detail.minutesUnit')}
          pad={pad}
          id="minutes"
          size={40}
        />
      </PadScroll>
      <PadFoot pad={pad} onPress={done} onlyTyping />
    </Sheet>
  )
}

function RestForm({ open, at, workout, onClose, onExercise }: FormProps & { at: string }) {
  const { t } = useTranslation()
  const titleId = useId()
  const exercise = workout.exercises.find((e) => e.key === at)
  const [seconds, setSeconds] = useState(() => String(exercise?.rest_seconds ?? 0))
  const pad = usePad(['rest'])
  const typing = useFoot(pad).away
  const done = () => {
    if (Number(seconds) !== (exercise?.rest_seconds ?? 0)) onExercise(at, { rest_seconds: Math.round(Number(seconds) || 0) })
    onClose()
  }
  return (
    <Sheet open={open} onClose={orAway(pad, done)} labelledBy={titleId}>
      <SheetHead title={t('workouts.page.restTitle')} sub={shortExerciseName(exercise?.exercise?.name ?? '')} titleId={titleId} onClose={typing ? undefined : done} closeLabel={t('common.done')} />
      <NumberLine
        rule={REST}
        value={seconds}
        onChange={setSeconds}
        name={t('workouts.page.restName')}
        unit={t('workouts.page.restName')}
        pad={pad}
        id="rest"
      />
      <PadFoot pad={pad} onPress={done} onlyTyping />
    </Sheet>
  )
}
