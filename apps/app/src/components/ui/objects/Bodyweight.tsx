import { Circle, Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A yoga mat: laid flat in front, its far end rolled up (no gear, just the floor).
export function Bodyweight({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['cyan'])
  const [light, mid, deep] = stops.cyan
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="50" cy="86" rx="40" ry="5" fill={SHADOW} opacity={0.16} />
      <Path d="M18 86 L72 86 L88 56 L34 56 Z" fill={deep} />
      <Path d="M16 81 L70 81 L86 51 L32 51 Z" fill={fill('cyan')} />
      <Path d="M24 75 L62 75 L74 56" fill="none" stroke={light} strokeWidth={2} strokeLinecap="round" opacity={0.7} />
      <Rect x="40" y="18" width="46" height="34" rx="17" fill={deep} />
      <Rect x="40" y="16" width="46" height="34" rx="17" fill={fill('cyan')} />
      <Circle cx="40" cy="33" r="17" fill={deep} />
      <Circle cx="38" cy="32" r="17" fill={fill('cyan')} />
      <Circle cx="38" cy="32" r="10.5" fill="none" stroke={deep} strokeWidth={2.5} opacity={0.55} />
      <Circle cx="38" cy="32" r="4.5" fill="none" stroke={mid} strokeWidth={2.5} />
      <Path d="M46 21 L80 21" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={0.5} />
    </ObjectFrame>
  )
}
