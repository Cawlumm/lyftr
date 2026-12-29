import { Text, View } from 'react-native'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'

export interface Hint { title: string; body?: string }

/** The one thing to do now, over the button that does it: a new lifter's first set of an exercise. */
export function FirstSet({ hint }: { hint: Hint }) {
  const { isDark } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  return (
    <View testID="gym-first-set" accessible className="items-center">
      <Text maxFontSizeMultiplier={1.3} className="text-center font-display text-[19px] leading-[24px]" style={{ color: ink.text }}>{hint.title}</Text>
      {hint.body ? <Text numberOfLines={3} maxFontSizeMultiplier={1.2} className="text-center font-sans-semibold text-[15px] leading-[19px]" style={{ color: ink.quiet }}>{hint.body}</Text> : null}
    </View>
  )
}
