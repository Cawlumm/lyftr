import { memo } from 'react'
import { Platform, View } from 'react-native'
import { muscleLabel, useTranslation, type Exercise } from '@lyftr/shared'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { AppText } from '../ui'
import { BodyFigures } from '../figures/ExerciseFigure'

const HEIGHT = 260

/** The muscles an exercise works: the body, front and back, with their names under it, the main one
 *  first. One sentence to a screen reader. Memoized: the page around it renders for much else. */
export const MuscleDiagram = memo(function MuscleDiagram({ exercise, words }: {
  exercise: Exercise
  /** The names alone, where the page's big picture is the body already. */
  words?: boolean
}) {
  const { t } = useTranslation()
  if (!exercise.muscle_group) return null
  const main = muscleChipLabel(exercise.muscle_group)
  const also = (exercise.secondary_muscles ?? []).filter((m) => m !== exercise.muscle_group)
  const summary = also.length > 0
    ? t('exercises.detail.musclesWorkedLabel', { primary: main, secondary: also.map(muscleChipLabel).join(', ') })
    : t('exercises.detail.musclesWorkedLabelOne', { primary: main })
  const hidden = Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }
  return (
    <View accessible accessibilityLabel={summary}>
      <View {...hidden} className={words ? '' : 'items-center gap-3'}>
        {words ? null : <BodyFigures exercise={exercise} height={HEIGHT} />}
        <View className={words ? '' : 'items-center'}>
          <AppText variant="subheading">{main}</AppText>
          {also.length > 0 ? <AppText variant="body" color="secondary" className={words ? '' : 'text-center'}>{t('exercises.detail.also', { list: also.map((m) => muscleLabel(m).toLocaleLowerCase()).join(', ') })}</AppText> : null}
        </View>
      </View>
    </View>
  )
})
