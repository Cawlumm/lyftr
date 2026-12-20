import { Circle, Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function Kettlebell({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['lilac'])
  const [, mid, deep] = stops.lilac
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="24" ry="4" fill={SHADOW} opacity={0.16} />
      <Path d="M32 44 C28 16 68 16 64 44" fill="none" stroke={deep} strokeWidth={9} strokeLinecap="round" />
      <Path d="M32 44 C28 16 68 16 64 44" fill="none" stroke={mid} strokeWidth={5} strokeLinecap="round" />
      <Circle cx="48" cy="60" r="26" fill={fill('lilac')} />
      <Ellipse cx="48" cy="84" rx="14" ry="3" fill={deep} opacity={0.45} />
      <Circle cx="48" cy="62" r="9" fill="#fff" opacity={0.28} />
      <Rect x="31" y="48" width="7" height="16" rx="3.5" fill="#fff" opacity={0.6} rotation={20} origin="34.5, 56" />
    </ObjectFrame>
  )
}
