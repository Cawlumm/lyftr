import { useState } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'
import { useTranslation, type ImportNewExercise, type ImportPreviewExercise } from '@lyftr/shared'
import { AppText, Card, FieldHeader, IconTileGroup, Sheet, SheetButton } from '../ui'
import { Dumbbell, Layers, Pencil, Target } from '../ui/icons'
import { CATEGORY_OPTIONS, DEFAULT_CATEGORY, DEFAULT_EQUIPMENT, EQUIPMENT_OPTIONS, MUSCLE_GROUPS, MUSCLE_VALUES } from '../workouts/exerciseOptions'
import { BodyMapPicker } from '../workouts/BodyMapPicker'
import { muscleChipLabel, titleCase } from '../../utils/exerciseUtils'

interface Props {
  /** The file's exercise to create; null closes the sheet. */
  exercise: ImportPreviewExercise | null
  /** What is already chosen for it, to start from; the server's guess otherwise. */
  current?: ImportNewExercise | null
  onSave: (value: ImportNewExercise) => void
  onClose: () => void
}

const offered = (list: readonly string[], v: string | undefined, fallback: string) => (v && list.includes(v) ? v : fallback)
const OFFERED_EQUIPMENT: readonly string[] = EQUIPMENT_OPTIONS.map((o) => o.value)
const OFFERED_CATEGORY: readonly string[] = CATEGORY_OPTIONS.map((o) => o.value)
// Room left for the sheet's own title and button.
const SHEET_CHROME = 200

function Body({ exercise, current, onSave }: { exercise: ImportPreviewExercise; current?: ImportNewExercise | null; onSave: Props['onSave'] }) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const start = current ?? exercise.new_guess
  const [muscle, setMuscle] = useState<string | null>(start?.muscle_group && MUSCLE_VALUES.includes(start.muscle_group) ? start.muscle_group : null)
  const [equipment, setEquipment] = useState(offered(OFFERED_EQUIPMENT, start?.equipment, DEFAULT_EQUIPMENT))
  const [category, setCategory] = useState(offered(OFFERED_CATEGORY, start?.category, DEFAULT_CATEGORY))
  const [missing, setMissing] = useState(false)
  const groups = MUSCLE_GROUPS.map((g) => ({ key: g.key, label: t(g.labelKey), muscles: g.muscles.map((m) => ({ value: m, label: muscleChipLabel(m) })) }))

  const save = () => {
    if (!muscle) { setMissing(true); return }
    onSave({ muscle_group: muscle, category, equipment })
  }

  return (
    <View className="px-6">
      <AppText variant="heading" headingLevel={2} className="mb-3 text-center">{t('settings.data.import.newExercise.title')}</AppText>
      <ScrollView style={{ maxHeight: Math.max(240, height - SHEET_CHROME) }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="gap-4 pb-4">
          <View>
            <FieldHeader icon={Pencil} label={t('settings.data.import.newExercise.name')} />
            <Card><AppText variant="bodySemibold">{exercise.source_name}</AppText></Card>
          </View>
          <View>
            <FieldHeader icon={Target} label={t('settings.data.import.newExercise.muscle')} required />
            <Card className="gap-3">
              <BodyMapPicker value={muscle} onChange={(m) => { setMuscle(m); setMissing(false) }} groups={groups} invalid={missing} />
              {missing ? <AppText variant="caption" color="error">{t('settings.data.import.newExercise.muscleRequired')}</AppText> : null}
            </Card>
          </View>
          <View>
            <FieldHeader icon={Dumbbell} label={t('settings.data.import.newExercise.equipment')} />
            <IconTileGroup
              layout="tile"
              label={t('settings.data.import.newExercise.equipment')}
              options={EQUIPMENT_OPTIONS.map((o) => ({ value: o.value, icon: o.icon, label: t(o.labelKey) }))}
              value={equipment}
              onChange={setEquipment}
            />
          </View>
          <View>
            <FieldHeader icon={Layers} label={t('settings.data.import.newExercise.category')} />
            <IconTileGroup
              label={t('settings.data.import.newExercise.category')}
              options={CATEGORY_OPTIONS.map((o) => ({ value: o.value, icon: o.icon, label: titleCase(t(o.labelKey)) }))}
              value={category}
              onChange={setCategory}
            />
          </View>
        </View>
      </ScrollView>
      <SheetButton label={t('settings.data.import.newExercise.save')} variant="primary" onPress={save} />
    </View>
  )
}

// The one thing an imported exercise needs that the file cannot say: where it sits on the body.
// Its name is the file's own and is not editable here; equipment and category start from the
// server's guess.
export function ImportNewExerciseSheet({ exercise, current, onSave, onClose }: Props) {
  return (
    <Sheet open={exercise !== null} onClose={onClose}>
      {exercise ? <Body key={exercise.source_name} exercise={exercise} current={current} onSave={onSave} /> : null}
    </Sheet>
  )
}
