import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation, type Exercise } from '@lyftr/shared'
import { ChevronRight } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { MOTION_SKY, PLATE } from '../../ui/objects/hues'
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
      className={`mb-2 flex-row items-center gap-3 rounded-3xl active:opacity-70 ${small ? 'min-h-[54px] p-[5px] pr-2.5' : 'min-h-[86px] p-[7px] pr-3'} ${interactive('hover:opacity-80')}`}
      style={{ backgroundColor: MOTION_SKY[isDark ? 'dark' : 'light'].card }}
    >
      {uri && !failed ? (
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ExerciseMotion quiet sky source={{ uri }} endUrl={exercise.photo_id ? undefined : exercise.image_url_end} onError={() => setFailed(true)} className={small ? 'h-[44px] w-[66px] rounded-2xl' : 'h-[74px] w-[112px] rounded-[18px]'} />
        </View>
      ) : null}
      <View className="flex-1 pl-1">
        <Text className="font-sans-bold text-base leading-5 text-tx-primary">{title}</Text>
        {hint ? <Text className={`mt-0.5 font-sans leading-[18px] ${small ? 'text-[13px]' : 'text-sm'}`} style={{ color: ink.quiet }}>{hint}</Text> : null}
      </View>
      <ChevronRight size={18} color={colors.txMuted} />
    </Pressable>
  )
}
