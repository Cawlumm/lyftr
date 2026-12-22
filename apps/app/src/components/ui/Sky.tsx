import { LinearGradient } from 'expo-linear-gradient'
import { useTheme } from '../../theme/useTheme'
import { SKY } from './objects/hues'

// One sky from Welcome to the first finished workout, fading into the page. Behind everything and out
// of layout. `tall` is for a screen whose picture stands in it.
export function Sky({ tall = false, page = false }: { tall?: boolean; /** The top of an ordinary page. */ page?: boolean }) {
  const { isDark, colors } = useTheme()
  const [top, middle] = SKY[isDark ? 'dark' : 'light']
  return (
    <LinearGradient
      testID="sky"
      pointerEvents="none"
      colors={[top, middle, colors.base]}
      locations={[0, 0.55, 1]}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: page ? 300 : tall ? '75%' : '62%' }}
    />
  )
}
