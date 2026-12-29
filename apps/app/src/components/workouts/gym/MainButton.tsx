import { Pressable, Text, useWindowDimensions } from 'react-native'
import { formatDuration, useTranslation } from '@lyftr/shared'
import { useRestTimer } from '../../../hooks/useRestTimer'
import { WEB_BUTTON } from '../../ui/interaction'
import { useTheme } from '../../../theme/useTheme'
import { useRunningSeconds } from './useRunningSeconds'

interface Props {
  label: string
  /** For a screen reader: the words and this set's numbers. */
  say?: string
  small: boolean
  onPress: () => void
  /** A running hold: the words are "Stop at" its time now, and say so once the target is reached. */
  hold?: { since: number; base?: number; target?: number }
  /** An outline: it can be pressed, but it is not what to do now. */
  quiet?: boolean
}

// The one button that logs a set. One size and one place in every state; only its words change.
export function MainButton({ label, say, small, onPress, hold, quiet }: Props) {
  const { t } = useTranslation()
  const { isDark, colors, brand } = useTheme()
  const { width, fontScale } = useWindowDimensions()
  const seconds = useRunningSeconds(hold?.since, hold?.base)
  const words = hold ? t(hold.target && seconds >= hold.target ? 'gym.plate.held' : 'gym.plate.stopAt', { time: formatDuration(seconds) }) : label
  const height = fontScale > 1.3 ? 78 : small ? 58 : 62
  const fill = isDark ? brand.cyan : colors.txPrimary
  return (
    <Pressable
      testID="gym-main-button"
      onPress={onPress}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={hold ? words : say ?? words}
      className="w-full items-center justify-center rounded-full px-3 active:opacity-80"
      style={{ height, borderWidth: 2, borderColor: fill, backgroundColor: quiet ? 'transparent' : fill }}
    >
      {/* Smaller on the narrowest phones: "entrenamiento" was cut off. */}
      <Text maxFontSizeMultiplier={1.6} numberOfLines={2} className={`text-center font-display leading-[23px] ${width < 360 ? 'text-[17px]' : 'text-[19px]'}`} style={{ color: quiet ? colors.txPrimary : colors.txInverse, fontVariant: ['tabular-nums'] }}>
        {words}
      </Text>
    </Pressable>
  )
}

/** The same button in a workout: quiet, with its own words, for as long as a rest runs. A leaf, so the
 *  once-a-second tick redraws only this. */
export function WorkoutButton({ rest, ...props }: Props & { rest?: { label: string; say: string } }) {
  const { active, done } = useRestTimer()
  return rest && active && !done ? <MainButton {...props} {...rest} quiet /> : <MainButton {...props} />
}
