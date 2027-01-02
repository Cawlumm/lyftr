import { View } from 'react-native'
import { isBodyOnly, trackingTypeOf, type Exercise } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { OptionObject } from '../onboarding/OptionObject'
import { objectForEquipment } from '../onboarding/options'
import { timedObject } from '../ui/objects'
import { PLAN_TILE } from '../ui/objects/hues'
import { SoftEllipse } from '../ui/SoftEllipse'

/** What an exercise is done with, on a small tile: it stands in where there is no picture of the movement. */
export function EquipmentTile({ exercise, size }: { exercise: Partial<Pick<Exercise, 'equipment' | 'tracking_type'>> | undefined; size: number }) {
  const { isDark } = useTheme()
  const tile = PLAN_TILE[isDark ? 'dark' : 'light']
  return (
    <View className="items-center justify-center overflow-hidden rounded-xl" style={{ width: size, height: size, backgroundColor: tile.edge }}>
      <SoftEllipse width={size} height={size} color={tile.middle} opacity={1} />
      <OptionObject objectKey={timedObject(trackingTypeOf(exercise), isBodyOnly(exercise?.equipment)) ?? objectForEquipment(exercise?.equipment)} size={size * 0.875} />
    </View>
  )
}
