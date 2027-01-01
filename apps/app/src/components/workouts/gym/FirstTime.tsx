import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation, type Exercise } from '@lyftr/shared'
import { ChevronRight } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useExercisePhoto } from '../../../hooks/useExercisePhoto'
import { useTheme } from '../../../theme/useTheme'
import { BodyCloseUp, MovingFigure } from '../../figures/ExerciseFigure'
import { useFigure, useFigureGround } from '../../figures/useFigure'
import { cataloguePhoto, showsCataloguePhotos } from '../cataloguePhoto'
import { EquipmentTile } from '../EquipmentTile'
import { ExerciseMotion } from '../ExerciseMotion'

/** In the place of "last time" for a lift never done: the movement, small, and one tap to How to. */
export function FirstTime({ exercise, weighted, small, onPress }: {
  exercise: Exercise
  /** The set takes a weight, so there is one to pick. */
  weighted: boolean
  small: boolean
  onPress: () => void
}) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const [failed, setFailed] = useState(false)
  const own = useExercisePhoto(exercise.id, 'thumb', exercise.photo_id)
  const uri = exercise.photo_id ? own.uri : cataloguePhoto(exercise.image_url)
  const { figure, onFigureError, figureWaits, body } = useFigure(exercise)
  const figureGround = useFigureGround()
  const title = t('workouts.howTo.firstTime')
  const hint = weighted ? t('workouts.howTo.firstWeight') : ''
  return (
    <Pressable
      testID="gym-first-time"
      onPress={onPress}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={[title, hint, t('workouts.howTo.open', { name: exercise.name })].filter(Boolean).join('. ')}
      className={`min-h-[52px] flex-row items-center gap-3 rounded-2xl active:opacity-70 ${interactive('hover:opacity-80')}`}
    >
      {figure || figureWaits || body ? (
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className={`overflow-hidden rounded-xl ${small ? 'h-[44px] w-[60px]' : 'h-[48px] w-[72px]'}`} style={{ backgroundColor: figureGround }}>
          {figure ? <MovingFigure name={figure} onError={onFigureError} />
            : body ? <BodyCloseUp exercise={exercise} width={small ? 60 : 72} height={small ? 44 : 48} /> : null}
        </View>
      ) : uri && !failed ? (
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ExerciseMotion quiet sky own={!!exercise.photo_id} source={{ uri }} endUrl={exercise.photo_id ? undefined : cataloguePhoto(exercise.image_url_end)} onError={() => setFailed(true)} className={small ? 'h-[44px] w-[60px] rounded-xl' : 'h-[48px] w-[72px] rounded-xl'} />
        </View>
      ) : !showsCataloguePhotos() && !exercise.is_custom ? (
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><EquipmentTile exercise={exercise} size={small ? 44 : 48} /></View>
      ) : null}
      <Text numberOfLines={4} maxFontSizeMultiplier={1.3} className={`flex-1 font-sans ${small ? 'text-[13px] leading-[17px]' : 'text-sm leading-[18px]'}`} style={{ color: ink.quiet }}>{hint || title}</Text>
      <ChevronRight size={18} color={colors.txMuted} />
    </Pressable>
  )
}
