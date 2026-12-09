import { useTranslation, type ImportPreviewExercise, type RowChoice } from '@lyftr/shared'
import { ActionSheet, type SheetAction } from '../ui'
import { Plus, Search } from '../ui/icons'

const MAX_SUGGESTIONS = 3

interface Props {
  /** The file's exercise being decided; null closes the sheet. */
  exercise: ImportPreviewExercise | null
  onChoose: (choice: RowChoice) => void
  /** Opens the exercise picker for this name. */
  onPickOther: () => void
  /** Opens the new-exercise sheet for this name. */
  onCreate: () => void
  onClose: () => void
}

// What can be done with one exercise name from the file: keep Lyftr's own match, take a suggested
// exercise, search for another, or create it. The follow-up (picker, new-exercise sheet) opens once
// this sheet has gone, which ActionSheet already guarantees.
export function ImportChoiceSheet({ exercise, onChoose, onPickOther, onCreate, onClose }: Props) {
  const { t } = useTranslation()
  const actions: SheetAction[] = []
  if (exercise?.match) {
    actions.push({ label: `${t('settings.data.import.choice.match')}: ${exercise.match.name}`, onPress: () => onChoose({ kind: 'match' }) })
  }
  for (const s of (exercise?.suggestions ?? []).filter((x) => x.id !== exercise?.match?.id).slice(0, MAX_SUGGESTIONS)) {
    actions.push({ label: s.name, onPress: () => onChoose({ kind: 'existing', id: s.id, name: s.name }) })
  }
  actions.push({ label: t('settings.data.import.choice.another'), icon: Search, onPress: onPickOther })
  actions.push({ label: t('settings.data.import.choice.createNew'), icon: Plus, onPress: onCreate })

  return (
    <ActionSheet
      open={exercise !== null}
      title={t('settings.data.import.exercises.title')}
      subtitle={exercise?.source_name}
      actions={actions}
      onClose={onClose}
    />
  )
}
