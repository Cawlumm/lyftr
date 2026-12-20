import { Circle, Ellipse, Path } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A looped resistance band with two grip handles (our proposal, in the kit's own palette).
export function Bands({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['rose', 'navy'])
  const [, mid, deep] = stops.rose
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="28" ry="4" fill={SHADOW} opacity={0.16} />
      <Path d="M24 34 C6 52 22 80 48 76 C74 72 90 48 72 34" fill="none" stroke={deep} strokeWidth={11} strokeLinecap="round" />
      <Path d="M24 34 C6 52 22 80 48 76 C74 72 90 48 72 34" fill="none" stroke={fill('rose')} strokeWidth={8} strokeLinecap="round" />
      <Path d="M18 52 C20 66 30 72 42 74" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" opacity={0.5} />
      <Circle cx="24" cy="30" r="11" fill={fill('navy')} />
      <Circle cx="72" cy="30" r="11" fill={fill('navy')} />
      <Circle cx="24" cy="30" r="4.5" fill={mid} />
      <Circle cx="72" cy="30" r="4.5" fill={mid} />
    </ObjectFrame>
  )
}
