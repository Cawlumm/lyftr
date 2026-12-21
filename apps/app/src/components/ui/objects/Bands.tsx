import { Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A looped resistance band hanging from two grip handles (our proposal, in the kit's own palette).
export function Bands({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['rose', 'navy'])
  const deep = stops.rose[2]
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="87" rx="28" ry="4" fill={SHADOW} opacity={0.16} />
      <Path d="M24 28 C4 50 22 82 48 78 C74 74 92 50 72 28" fill="none" stroke={deep} strokeWidth={11} strokeLinecap="round" />
      <Path d="M24 28 C4 50 22 82 48 78 C74 74 92 50 72 28" fill="none" stroke={fill('rose')} strokeWidth={8} strokeLinecap="round" />
      <Path d="M15 50 C18 66 30 74 42 76" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" opacity={0.5} />
      <Rect x="12" y="14" width="24" height="14" rx="7" fill={fill('navy')} />
      <Rect x="60" y="14" width="24" height="14" rx="7" fill={fill('navy')} />
      <Rect x="16" y="17" width="12" height="3" rx="1.5" fill="#fff" opacity={0.35} />
      <Rect x="64" y="17" width="12" height="3" rx="1.5" fill="#fff" opacity={0.35} />
    </ObjectFrame>
  )
}
