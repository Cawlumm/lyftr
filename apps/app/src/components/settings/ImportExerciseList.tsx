import { View, type LayoutChangeEvent } from 'react-native'
import { useTranslation, type ImportPreviewExercise, type RowChoice, type ReviewChoices } from '@lyftr/shared'
import { AppText, ListRow } from '../ui'
import { FoldToggle, OPTION_FOLD, useFold } from '../ui/fold'
import { useImportT, type LooseT } from './useImportT'
import { equipmentLabel, muscleChipLabel } from '../../utils/exerciseUtils'

interface Props {
  exercises: readonly ImportPreviewExercise[]
  choices: ReviewChoices
  onOpen: (sourceName: string) => void
  /** Where the "needs a choice" group starts, for a caller that scrolls to it. */
  onNeedsLayout?: (y: number) => void
}

const unset: RowChoice = { kind: 'unset' }

function outcome(e: ImportPreviewExercise, c: RowChoice, t: LooseT): { text: string; warn: boolean } {
  if (c.kind === 'existing') return { text: t('settings.data.import.exercises.row.matchedTo', { name: c.name }), warn: false }
  if (c.kind === 'match') return { text: t('settings.data.import.exercises.row.matchedTo', { name: e.match?.name ?? e.source_name }), warn: false }
  if (c.kind === 'new') {
    return { text: t('settings.data.import.exercises.row.new', { muscle: muscleChipLabel(c.muscle_group), equipment: equipmentLabel(c.equipment) }), warn: false }
  }
  return { text: t('settings.data.import.exercises.row.choose'), warn: true }
}

function Row({ exercise, choice, onOpen }: { exercise: ImportPreviewExercise; choice: RowChoice; onOpen: (name: string) => void }) {
  const { t } = useTranslation()
  const out = outcome(exercise, choice, useImportT())
  const usage = t('settings.data.import.exercises.row.usage', {
    sets: t('settings.data.import.exercises.row.sets', { count: exercise.count }),
    workouts: t('settings.data.import.exercises.row.workouts', { count: exercise.workouts }),
  })
  return (
    <ListRow
      className="min-h-[44px]"
      primary={<AppText variant="bodySemibold">{exercise.source_name}</AppText>}
      secondary={(
        <>
          <AppText variant="caption" color="muted">{usage}</AppText>
          <AppText variant="caption" color={out.warn ? 'warning' : 'secondary'}>{out.text}</AppText>
        </>
      )}
      onPress={() => onOpen(exercise.source_name)}
    />
  )
}

// One group that folds by the shared rule (fold.tsx).
function FoldedGroup({ title, rows, choices, onOpen }: { title: string; rows: readonly ImportPreviewExercise[]; choices: ReviewChoices; onOpen: (name: string) => void }) {
  const fold = useFold(rows, OPTION_FOLD)
  if (rows.length === 0) return null
  return (
    <View>
      <AppText variant="subheading" className="mb-1">{title}</AppText>
      {fold.shown.map((e) => <Row key={e.source_name} exercise={e} choice={choices[e.source_name] ?? unset} onOpen={onOpen} />)}
      {fold.folds ? (
        <View className="items-start pt-2">
          <FoldToggle open={fold.open} hidden={fold.hidden} onPress={fold.toggle} />
        </View>
      ) : null}
    </View>
  )
}

// The file's exercises in three groups: what needs a choice (first, never folded, so nothing
// blocking is ever out of sight), what will be created, and what matched.
export function ImportExerciseList({ exercises, choices, onOpen, onNeedsLayout }: Props) {
  const { t } = useTranslation()
  const kindOf = (e: ImportPreviewExercise) => (choices[e.source_name] ?? unset).kind
  const needs = exercises.filter((e) => kindOf(e) === 'unset')
  const created = exercises.filter((e) => kindOf(e) === 'new')
  const matched = exercises.filter((e) => ['match', 'existing'].includes(kindOf(e)))
  const layout = (ev: LayoutChangeEvent) => onNeedsLayout?.(ev.nativeEvent.layout.y)

  return (
    <View className="gap-4">
      {needs.length > 0 ? (
        <View onLayout={layout}>
          <AppText variant="subheading" color="warning" className="mb-1">
            {t('settings.data.import.exercises.needsChoice', { count: needs.length })}
          </AppText>
          {needs.map((e) => <Row key={e.source_name} exercise={e} choice={unset} onOpen={onOpen} />)}
        </View>
      ) : null}
      <FoldedGroup title={t('settings.data.import.exercises.willCreate', { count: created.length })} rows={created} choices={choices} onOpen={onOpen} />
      <FoldedGroup title={t('settings.data.import.exercises.matched', { count: matched.length })} rows={matched} choices={choices} onOpen={onOpen} />
    </View>
  )
}
