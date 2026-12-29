import { View } from 'react-native'
import { useTheme } from '../../theme/useTheme'

/** A day of a cycle that is not trained yet: an empty place, the outline of the plate to come. No
 *  plate is drawn for what is not done. */
export function EmptyPlace({ size, next }: { size: number; next: boolean }) {
  const { colors } = useTheme()
  return (
    <View
      testID={next ? 'empty-place-next' : 'empty-place'}
      style={{
        width: size, height: size, borderRadius: size / 2,
        borderWidth: next ? 2 : 1.5,
        borderColor: next ? colors.txPrimary : colors.txSecondary,
        opacity: next ? 1 : 0.4,
      }}
    />
  )
}
