import { View, type LayoutChangeEvent } from 'react-native'
import { semanticInk, useTranslation, type ImportPreviewExercise, type RowChoice, type ReviewChoices, type Translate } from '@lyftr/shared'
import { AppText, ListRow } from '../ui'
import { FoldToggle, OPTION_FOLD, useFold } from '../ui/fold'
import { ChevronRight, TriangleAlert } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { equipmentLabel, muscleChipLabel } from '../../utils/exerciseUtils'

interface Props {
  exercises: readonly ImportPreviewExercise[]
  choices: ReviewChoices
  onOpen: (sourceName: string) => void
  /** Where the "needs a choice" group starts, for a caller that scrolls to it. */
  onNeedsLayout?: (y: number) => void
}

const unset: RowChoice = { kind: 'unset' }

function outcome(e: ImportPreviewExercise, c: RowChoice, t: Translate): { text: string; warn: boolean } {
  if (c.kind === 'existing') return { text: t('settings.data.import.exercises.row.matchedTo', { name: c.name }), warn: false }
  if (c.kind === 'match') return { text: t('settings.data.import.exercises.row.matchedTo', { name: e.match?.name ?? e.source_name }), warn: false }
  if (c.kind === 'new') {
    return { text: t('settings.data.import.exercises.row.new', { muscle: muscleChipLabel(c.muscle_group), equipment: equipmentLabel(c.equipment) }), warn: false }
  }
  return { text: t('settings.data.import.exercises.row.choose'), warn: true }
}

// "2 sets in 1 workout": shared with the choice sheet, which says it again under the prompt.
export const usageLine = (e: ImportPreviewExercise, t: Translate) =>
  t('settings.data.import.exercises.row.usage', {
    sets: t('settings.data.import.exercises.row.sets', { count: e.count }),
    workouts: t('settings.data.import.exercises.row.workouts', { count: e.workouts }),
  })

function Row({ exercise, choice, onOpen }: { exercise: ImportPreviewExercise; choice: RowChoice; onOpen: (name: string) => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const out = outcome(exercise, choice, t)
  const usage = usageLine(exercise, t)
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
      right={choice.kind === 'unset' ? <ChevronRight size={18} color={colors.txMuted} /> : undefined}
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
  const { isDark } = useTheme()
  const kindOf = (e: ImportPreviewExercise) => (choices[e.source_name] ?? unset).kind
  const needs = exercises.filter((e) => kindOf(e) === 'unset')
  const created = exercises.filter((e) => kindOf(e) === 'new')
  const matched = exercises.filter((e) => ['match', 'existing'].includes(kindOf(e)))
  const layout = (ev: LayoutChangeEvent) => onNeedsLayout?.(ev.nativeEvent.layout.y)

  return (
    <View className="gap-4">
      {needs.length > 0 ? (
        <View onLayout={layout}>
          <View className="mb-1 flex-row items-center gap-2">
            <TriangleAlert size={16} color={semanticInk[isDark ? 'dark' : 'light'].warning} />
            <AppText variant="subheading" color="warning">
              {t('settings.data.import.exercises.needsChoice', { count: needs.length })}
            </AppText>
          </View>
          {needs.map((e) => <Row key={e.source_name} exercise={e} choice={unset} onOpen={onOpen} />)}
        </View>
      ) : null}
      <FoldedGroup title={t('settings.data.import.exercises.willCreate', { count: created.length })} rows={created} choices={choices} onOpen={onOpen} />
      <FoldedGroup title={t('settings.data.import.exercises.matched', { count: matched.length })} rows={matched} choices={choices} onOpen={onOpen} />
    </View>
  )
}
