import { Image, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { exerciseDone, groupOf, shortExerciseName, useTranslation, type ActiveSessionExercise } from '@lyftr/shared'
import { ChevronRight } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { DISC } from './art'
import { plateColour } from './model'

const D = 26
const STEP = 15

/** Under an exercise's name while it is in a superset: with what, that no rest comes between them, and
 *  the way there. The words are the same through every round, so nothing under it moves. */
export function SupersetLine({ rows, exIdx, onOpen }: {
  rows: ActiveSessionExercise[]
  exIdx: number
  /** Go to a partner. */
  onOpen: (exIdx: number) => void
}) {
  const { t } = useTranslation()
  const { isDark, colors } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  // Too narrow for both on one line: the partner's name has it to itself.
  const narrow = useWindowDimensions().width < 360
  const g = groupOf(rows, exIdx)
  if (!g) return null
  const size = g.end - g.start + 1
  // From the one after this, round to the first again: the order they are done in.
  const others = Array.from({ length: size - 1 }, (_, k) => g.start + ((exIdx - g.start + 1 + k) % size))
  const to = others.find((i) => !exerciseDone(rows[i].sets)) ?? others[0]
  const names = others.map((i) => shortExerciseName(rows[i].exercise.name)).join(', ')
  const words = t('gym.superset.with', { name: names })
  const plates = [exIdx, ...others].slice(0, 3)
  return (
    <Pressable
      testID="gym-superset-line"
      onPress={() => onOpen(to)}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={`${words}, ${t('gym.superset.noRest')}`}
      accessibilityHint={t('gym.superset.open', { name: rows[to].exercise.name })}
      className={`min-h-[44px] flex-row items-center gap-2.5 active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: D + STEP * (plates.length - 1), height: D }}>
        {plates.map((i, k) => (
          <Image key={i} fadeDuration={0} source={DISC[plateColour(rows, i, false)]} style={{ position: 'absolute', left: k * STEP, width: D, height: D, zIndex: plates.length - k }} />
        ))}
      </View>
      <View className="min-w-0 shrink">
        <Text numberOfLines={1} maxFontSizeMultiplier={1.4} className="font-sans-bold text-[15px] leading-[19px]" style={{ color: ink.text }}>{narrow ? names : words}</Text>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.4} className="font-sans-semibold text-[13px] leading-[17px]" style={{ color: ink.quiet }}>{t(narrow ? 'gym.superset.short' : 'gym.superset.noRest')}</Text>
      </View>
      <ChevronRight size={18} color={colors.txMuted} />
    </Pressable>
  )
}
