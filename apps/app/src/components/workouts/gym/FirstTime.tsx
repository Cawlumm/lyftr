import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation, type Exercise } from '@lyftr/shared'
import { ChevronRight } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useExercisePhoto } from '../../../hooks/useExercisePhoto'
import { useTheme } from '../../../theme/useTheme'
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
  const uri = exercise.photo_id ? own.uri : exercise.image_url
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
      {uri && !failed ? (
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ExerciseMotion quiet sky source={{ uri }} endUrl={exercise.photo_id ? undefined : exercise.image_url_end} onError={() => setFailed(true)} className={small ? 'h-[44px] w-[60px] rounded-xl' : 'h-[48px] w-[72px] rounded-xl'} />
        </View>
      ) : null}
      <Text numberOfLines={3} maxFontSizeMultiplier={1.6} className={`flex-1 font-sans ${small ? 'text-[13px] leading-[17px]' : 'text-sm leading-[18px]'}`} style={{ color: ink.quiet }}>{hint || title}</Text>
      <ChevronRight size={18} color={colors.txMuted} />
    </Pressable>
  )
}
