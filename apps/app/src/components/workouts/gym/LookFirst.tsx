import type { ReactNode } from 'react'
import { Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { shortExerciseName, useTranslation, type Exercise } from '@lyftr/shared'
import { Button } from '../../ui/Button'
import { HowTo } from '../HowTo'
import { MainButton } from './MainButton'

// An exercise before its first set, for someone who has never done it: what it looks like and what to
// do first. Nothing is asked and no clock runs until they say they are set up.
export function LookFirst({ exercise, onReady, onSwap, rest, superset }: {
  exercise: Exercise
  onReady: () => void
  onSwap: () => void
  /** The rest still running from the set before. */
  rest?: ReactNode
  /** With what it is a superset, under its name. */
  superset?: ReactNode
}) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const name = shortExerciseName(exercise.name)
  return (
    <View testID="look-first" className="w-full max-w-[560px] flex-1 self-center">
      <Text role="heading" aria-level={2} numberOfLines={3} maxFontSizeMultiplier={1.4} className="px-5 pb-1 font-display text-tx-primary" style={{ fontSize: name.length > 22 || height < 700 ? 24 : 30 }}>{name}</Text>
      {superset ? <View className="px-5">{superset}</View> : null}
      <View className="flex-1">
        <HowTo key={exercise.id} exercise={exercise} />
      </View>
      <View className="gap-1 px-5 pt-2" style={{ paddingBottom: insets.bottom + 8 }}>
        {rest ? <View className="h-[68px]">{rest}</View> : null}
        <MainButton label={t('gym.look.ready')} small={height < 700} onPress={onReady} />
        <Button title={t('gym.look.swap')} variant="ghost" onPress={onSwap} />
      </View>
    </View>
  )
}
