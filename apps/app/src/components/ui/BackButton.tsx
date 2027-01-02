import { View } from 'react-native'
import { IconButton } from './IconButton'
import { ChevronLeft } from './icons'

// The one way back, on every page: the chevron onboarding has, standing on the same line as the
// words under it.
export function BackButton({ label, onPress, color }: { label: string; onPress: () => void; /** On a ground of its own colour. */ color?: string }) {
  return (
    <View className="-ml-1 self-start">
      <IconButton icon={ChevronLeft} label={label} onPress={onPress} variant="ghost" size="md" onSky color={color} />
    </View>
  )
}
