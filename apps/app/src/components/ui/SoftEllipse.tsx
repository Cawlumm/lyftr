import { useId } from 'react'
import { View, type ViewStyle } from 'react-native'
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg'

// The fall-off from the middle to the rim, eased at both ends so no edge or ring shows.
const FALLOFF = [
  [0, 1],
  [0.2, 0.9],
  [0.4, 0.65],
  [0.6, 0.35],
  [0.8, 0.1],
  [1, 0],
] as const

// A blurred ellipse, for the light behind the mascot and the shadow under it.
export function SoftEllipse({ width, height, color, opacity, style }: { width: number; height: number; color: string; opacity: number; style?: ViewStyle }) {
  const id = `soft${useId().replace(/\W/g, '')}`
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', width, height }, style]}>
      <Svg width={width} height={height}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
            {FALLOFF.map(([offset, share]) => (
              <Stop key={offset} offset={offset} stopColor={color} stopOpacity={share * opacity} />
            ))}
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}
