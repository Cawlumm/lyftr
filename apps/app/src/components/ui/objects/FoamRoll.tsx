import { Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A foam roller lying down: a rose cylinder with the hollow end facing front-right.
export function FoamRoll({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['rose', 'navy'])
  const [light, , deep] = stops.rose
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="50" cy="82" rx="38" ry="5" fill={SHADOW} opacity={0.16} />
      <Rect x="10" y="30" width="64" height="44" rx="22" fill={fill('rose')} />
      <Path d="M30 31 L30 73 M44 31 L44 73 M58 31 L58 73" stroke={deep} strokeWidth={2} opacity={0.22} />
      <Ellipse cx="74" cy="52" rx="14" ry="22" fill={light} />
      <Ellipse cx="74" cy="52" rx="14" ry="22" fill="none" stroke={deep} strokeWidth={2} opacity={0.4} />
      <Ellipse cx="75" cy="52" rx="7" ry="12" fill={fill('navy')} />
      <Rect x="16" y="36" width="44" height="4" rx="2" fill="#fff" opacity={0.5} />
    </ObjectFrame>
  )
}
