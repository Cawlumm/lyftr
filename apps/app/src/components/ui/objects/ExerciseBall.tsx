import { Circle, Ellipse, Path } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A stability ball: big and glossy, with the panel seams meeting at the valve on top.
export function ExerciseBall({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['cyan'])
  const deep = stops.cyan[2]
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="87" rx="30" ry="4" fill={SHADOW} opacity={0.16} />
      <Circle cx="48" cy="50" r="36" fill={fill('cyan')} />
      <Path d="M48 14 C32 30 32 70 48 86 M48 14 C64 30 64 70 48 86" fill="none" stroke={deep} strokeWidth={2} opacity={0.55} />
      <Circle cx="48" cy="17" r="3" fill={deep} opacity={0.6} />
      <Path d="M24 36 C27 28 33 22 41 19" fill="none" stroke="#fff" strokeWidth={5} strokeLinecap="round" opacity={0.5} />
    </ObjectFrame>
  )
}
