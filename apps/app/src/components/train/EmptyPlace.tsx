import { View } from 'react-native'
import { useTheme } from '../../theme/useTheme'

/** A day of a round that is not trained yet: an empty place, the outline of the plate to come. No
 *  plate is drawn for what is not done. */
export function EmptyPlace({ size, next, picked }: { size: number; next: boolean; picked?: boolean }) {
  const { colors, accent } = useTheme()
  return (
    <View
      testID={next ? 'empty-place-next' : 'empty-place'}
      style={{
        width: size, height: size, borderRadius: size / 2,
        borderWidth: next || picked ? 2 : 1.5,
        borderColor: picked ? accent : next ? colors.txPrimary : colors.txSecondary,
        opacity: next || picked ? 1 : 0.4,
      }}
    />
  )
}
