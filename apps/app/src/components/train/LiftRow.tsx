import { Pressable, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { shortExerciseName, useTranslation, weightShort, type PlannedLift } from '@lyftr/shared'
import { AppText, interactive, linkProps } from '../ui'
import { useBests, useSettingsStore } from '../../lib/lyftr'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { LiftThing, THING } from './LiftThing'
import { liftFigures, weightText } from './words'

// A narrow phone gives the names the room.
const useThingScale = () => (useWindowDimensions().width < 360 ? 0.72 : 1)

/** Where a row's words begin, for a line under them. */
export const useRowText = () => THING.w * useThingScale() + 12

/** A lift of a workout to come: what it is done with, its name and its numbers. Opens how it is done. */
export function LiftRow({ lift: l, href }: { lift: PlannedLift; href: string }) {
  const { t } = useTranslation()
  const scale = useThingScale()
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const settings = useSettingsStore((s) => s.settings)
  const bests = useBests((s) => s.bests)
  const [amount, weight] = liftFigures(l, wUnit, t as never)
  const was = l.was !== undefined && wUnit ? weightText(l.was, wUnit) : ''
  return (
    <Pressable
      {...linkProps(href, () => router.navigate(href as never))}
      accessibilityLabel={[l.name, amount, weight, was ? t('train.was', { weight: was }) : ''].filter(Boolean).join(', ')}
      className={`min-h-[64px] flex-row items-center gap-3 py-2 active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
    >
      <LiftThing
        start
        scale={scale}
        exercise={l}
        picture={l.picture} lbs={l.weight} unit={unit} settings={settings}
        heaviest={bests?.find((b) => b.exercise_id === l.exerciseId)?.heaviest ?? 0}
      />
      <View className="min-w-0 flex-1">
        <AppText variant="subheading" className="text-[16.5px] leading-[20px]">{shortExerciseName(l.name)}</AppText>
        <AppText variant="bodySemibold" color="secondary" className="text-[15px]">
          {amount}
          {weight ? ' · ' : ''}
          {was ? <AppText variant="bodySemibold" color="secondary" className="text-[15px] line-through opacity-70">{was}  </AppText> : null}
          {weight}
        </AppText>
      </View>
    </Pressable>
  )
}
