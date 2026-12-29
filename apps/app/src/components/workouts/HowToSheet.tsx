import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { shortExerciseName, hasEquipmentToShow, lastSetFor, lastTimeWords, useTranslation, weightShort, type Exercise } from '@lyftr/shared'
import { useLastTimes } from '../../lib/useLastTime'
import { useDisplayUnit, useDistanceUnit } from '../../lib/useUnitKnown'
import { AppText, Sheet } from '../ui'
import { WEB_BUTTON } from '../ui/interaction'
import { MOTION_SKY } from '../ui/objects/hues'
import { equipmentLabel, muscleChipLabel } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import { HowTo } from './HowTo'
import { MainButton } from './gym/MainButton'

/** How to over a list being picked from: look, then take it or go back. */
export function HowToSheet({ exercise, action, onAction, onClose }: {
  /** Absent while closed. */
  exercise: Exercise | null
  /** What the button at the foot says. */
  action: string
  onAction: (exercise: Exercise) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { isDark, accent } = useTheme()
  const { height } = useWindowDimensions()
  const lastTimes = useLastTimes()
  const unit = weightShort(useDisplayUnit())
  const dUnit = useDistanceUnit()
  if (!exercise) return null
  // Last time's numbers where there are some: what helps to choose. Else what it works, and with what.
  const last = lastTimeWords(lastSetFor(lastTimes, exercise.id, [{}], 0), { unit, distanceUnit: dUnit, t })
  const facts = last?.text ?? [muscleChipLabel(exercise.muscle_group), hasEquipmentToShow(exercise.equipment) ? equipmentLabel(exercise.equipment) : ''].filter(Boolean).join(' · ')
  return (
    <Sheet open onClose={onClose} labelledBy="how-to-sheet">
      <View testID="how-to-sheet" style={{ height: Math.round(height * 0.78) }}>
        <LinearGradient pointerEvents="none" colors={[MOTION_SKY[isDark ? 'dark' : 'light'].fade[0], `${MOTION_SKY[isDark ? 'dark' : 'light'].fade[0]}00`]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 240 }} />
        <View className="flex-row items-center gap-3 px-5 pb-1">
          <View className="flex-1">
            <View nativeID="how-to-sheet"><AppText variant="heading" numberOfLines={2}>{shortExerciseName(exercise.name)}</AppText></View>
            <AppText variant="caption" color="secondary">{facts}</AppText>
          </View>
          <Pressable onPress={onClose} accessibilityRole={WEB_BUTTON} className="min-h-11 min-w-14 items-end justify-center active:opacity-60">
            <Text className="font-sans-bold text-base" style={{ color: accent }}>{t('common.back')}</Text>
          </Pressable>
        </View>
        <HowTo key={exercise.id} exercise={exercise} framed />
        <View className="px-5 pt-2">
          <MainButton label={action} small={false} onPress={() => onAction(exercise)} />
        </View>
      </View>
    </Sheet>
  )
}
