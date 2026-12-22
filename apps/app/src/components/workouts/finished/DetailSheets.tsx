import { useId, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslation, workoutDay, movedToDay, todayStr, dayToLocalDate, type EditableWorkout, type WorkoutChange } from '@lyftr/shared'
import { Alert, DateInput, Field, Sheet, SheetHead } from '../../ui'
import { NumberLine } from '../../ui/NumberLine'
import type { NumberRule } from '../../ui/numberLine'
import { useKept } from './useKept'

type Info = Extract<WorkoutChange, { t: 'info' }>['patch']

export type Detail = 'name' | 'note' | 'when'

const MINUTES: NumberRule = { step: 1, min: 0, max: 1440, mode: 'numeric' }

interface Props {
  detail: Detail | null
  workout: EditableWorkout
  onClose: () => void
  onChange: (patch: Info) => void
}

/** The name, the note, or the day and length: each saved as its sheet closes. */
export function DetailSheet({ detail, ...rest }: Props) {
  const [kept, opening] = useKept(detail)
  if (!kept) return null
  return kept === 'when'
    ? <WhenForm key={opening} open={!!detail} {...rest} />
    : <TextForm key={opening} open={!!detail} field={kept} {...rest} />
}

type FormProps = Omit<Props, 'detail'> & { open: boolean }

function TextForm({ open, field, workout, onClose, onChange }: FormProps & { field: 'name' | 'note' }) {
  const { t } = useTranslation()
  const titleId = useId()
  const was = field === 'name' ? workout.name : workout.notes ?? ''
  const [text, setText] = useState(was)
  const [blank, setBlank] = useState(false)
  const done = () => {
    const next = text.trim()
    // A second close leaves the name as it was.
    if (field === 'name' && !next && !blank) { setBlank(true); return }
    if (next !== was && (next || field === 'note')) onChange(field === 'name' ? { name: next } : { notes: next })
    onClose()
  }
  const title = field === 'name' ? t('workouts.form.name') : t('common.notes')
  return (
    <Sheet open={open} onClose={done} labelledBy={titleId}>
      <SheetHead title={title} titleId={titleId} onClose={done} closeLabel={t('common.done')} />
      <View className="gap-3 px-[22px] pt-2">
        <Field
          accessibilityLabel={title}
          autoFocus
          value={text}
          onChangeText={(v) => { setBlank(false); setText(v) }}
          multiline={field === 'note'}
          onSubmitEditing={field === 'name' ? done : undefined}
          returnKeyType={field === 'name' ? 'done' : undefined}
        />
        {blank ? <Alert variant="error" size="compact">{t('workouts.form.errors.nameRequired')}</Alert> : null}
      </View>
    </Sheet>
  )
}

function WhenForm({ open, workout, onClose, onChange }: FormProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const [day, setDay] = useState(() => workoutDay(workout))
  const [minutes, setMinutes] = useState(() => String(Math.round(workout.duration / 60)))
  const [typing, setTyping] = useState(false)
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
    <Sheet open={open} onClose={done} labelledBy={titleId}>
      <SheetHead title={t('workouts.page.when')} titleId={titleId} onClose={typing ? () => setTyping(false) : done} closeLabel={t('common.done')} />
      <ScrollView keyboardShouldPersistTaps="handled">
        <View className="px-[22px] pb-3 pt-2">
          <DateInput label={t('workouts.form.date')} value={day} onChange={setDay} maximumDate={today} />
        </View>
        <NumberLine
          rule={MINUTES}
          value={minutes}
          onChange={setMinutes}
          name={t('workouts.form.duration')}
          unit={t('workouts.detail.minutesUnit')}
          typing={typing}
          onTypingChange={setTyping}
          size={40}
        />
      </ScrollView>
    </Sheet>
  )
}
