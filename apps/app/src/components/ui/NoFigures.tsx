import { View } from 'react-native'
import { AppText } from './Typography'

// Where a chart would be while its figures cannot be shown (weights in an unknown unit).
export function NoFigures({ height }: { height: number }) {
  return (
    <View style={{ height }} className="items-center justify-center">
      <AppText variant="body" color="muted">–</AppText>
    </View>
  )
}
