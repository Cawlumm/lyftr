import { Circle, Ellipse, Path } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A weighted ball: navy leather with two seams crossing, a sky highlight.
export function MedicineBall({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['navy', 'sky'])
  const sky = stops.sky[1]
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="26" ry="4" fill={SHADOW} opacity={0.16} />
      <Circle cx="48" cy="52" r="30" fill={fill('navy')} />
      <Path d="M20 42 C36 56 60 56 76 42" fill="none" stroke={sky} strokeWidth={2.5} strokeLinecap="round" opacity={0.85} />
      <Path d="M48 22 C38 38 38 66 48 82" fill="none" stroke={sky} strokeWidth={2.5} strokeLinecap="round" opacity={0.85} />
      <Path d="M30 34 C34 30 40 27 46 26" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" opacity={0.4} />
    </ObjectFrame>
  )
}
