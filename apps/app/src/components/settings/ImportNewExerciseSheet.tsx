import { useState, useId } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'
import { useTranslation, type ImportNewExercise, type ImportPreviewExercise } from '@lyftr/shared'
import { AppText, Card, FieldHeader, IconTileGroup, Sheet, SheetButton, SheetHead } from '../ui'
import { Dumbbell, Layers, Pencil, Target } from '../ui/icons'
import { categoryTiles, equipmentTiles, muscleGroupsFor, startCategory, startEquipment, startMuscle } from '../workouts/exerciseOptions'
import { BodyMapPicker } from '../workouts/BodyMapPicker'

interface Props {
  /** The file's exercise to create; null closes the sheet. */
  exercise: ImportPreviewExercise | null
  /** What is already chosen for it, to start from; the server's guess otherwise. */
  current?: ImportNewExercise | null
  onSave: (value: ImportNewExercise) => void
  onClose: () => void
}

// Room left for the sheet's own title and button.
const SHEET_CHROME = 200

function Body({ exercise, current, onSave, onClose, titleId }: { exercise: ImportPreviewExercise; current?: ImportNewExercise | null; onSave: Props['onSave']; onClose: () => void; titleId: string }) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const start = current ?? exercise.new_guess
  const [muscle, setMuscle] = useState<string | null>(startMuscle(start?.muscle_group))
  const [equipment, setEquipment] = useState(startEquipment(start?.equipment))
  const [category, setCategory] = useState(startCategory(start?.category))
  const [missing, setMissing] = useState(false)
  const groups = muscleGroupsFor(t)

  const save = () => {
    if (!muscle) { setMissing(true); return }
    onSave({ muscle_group: muscle, category, equipment })
  }

  return (
    <View>
      <SheetHead title={t('settings.data.import.newExercise.title')} titleId={titleId} onClose={onClose} />
      <View className="px-[22px]">
      <ScrollView style={{ maxHeight: Math.max(240, height - SHEET_CHROME) }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="gap-4 pb-20">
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
              options={equipmentTiles(t)}
              value={equipment}
              onChange={setEquipment}
            />
          </View>
          <View>
            <FieldHeader icon={Layers} label={t('settings.data.import.newExercise.category')} />
            <IconTileGroup
              label={t('settings.data.import.newExercise.category')}
              options={categoryTiles(t)}
              value={category}
              onChange={setCategory}
            />
          </View>
        </View>
      </ScrollView>
      <SheetButton label={t('settings.data.import.newExercise.save')} variant="primary" onPress={save} />
      </View>
    </View>
  )
}

// The one thing an imported exercise needs that the file cannot say: where it sits on the body.
// Its name is the file's own and is not editable here; equipment and category start from the
// server's guess.
export function ImportNewExerciseSheet({ exercise, current, onSave, onClose }: Props) {
  const titleId = useId()
  return (
    <Sheet open={exercise !== null} onClose={onClose} labelledBy={titleId}>
      {exercise ? <Body key={exercise.source_name} exercise={exercise} current={current} onSave={onSave} onClose={onClose} titleId={titleId} /> : null}
    </Sheet>
  )
}
