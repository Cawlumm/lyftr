import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useTheme } from '../../theme/useTheme'
import { Choice, ChoiceArt, ChoiceMark, type ChoiceProps } from './choice'
import { AppText } from './Typography'

// Row height, its picture, and how far the words keep clear of the picture and the control.
const SIZE = {
  regular: { height: 94, art: 90, clear: 144, mark: 12 },
  compact: { height: 80, art: 72, clear: 126, mark: 8 },
} as const
export const rowArt = (compact: boolean) => SIZE[compact ? 'compact' : 'regular'].art
const ART_RIGHT = 46

// An option as a row: the name and one line under it, the picture to their right, the control in the
// corner. For a list read from top to bottom; pictures that carry the choice get a ChoiceTile.
export function ChoiceRow({ compact = false, object, ...choice }: ChoiceProps & { compact?: boolean; /** Its picture, `rowArt(compact)` square. */ object: ReactNode }) {
  const { colors } = useTheme()
  const dim = SIZE[compact ? 'compact' : 'regular']
  return (
    <Choice {...choice} radius={24} minHeight={dim.height} fill="left">
      <View style={{ position: 'absolute', right: ART_RIGHT, top: (dim.height - dim.art) / 2 }}>
        <ChoiceArt size={dim.art}>{object}</ChoiceArt>
      </View>
      <View className="grow justify-center py-3" style={{ paddingLeft: 18, paddingRight: dim.clear, minHeight: dim.height }}>
        <AppText variant="heading" style={{ fontSize: 19, lineHeight: 23, letterSpacing: -0.3 }}>{choice.label}</AppText>
        {choice.detail ? <AppText variant="caption" className="mt-0.5 text-[13px] leading-[17px]" style={choice.selected ? { color: colors.txPrimary } : undefined}>{choice.detail}</AppText> : null}
      </View>
      <ChoiceMark inset={dim.mark} quiet />
    </Choice>
  )
}
