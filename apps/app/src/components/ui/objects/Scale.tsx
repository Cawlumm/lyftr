import { Circle, Ellipse, Path, Rect } from 'react-native-svg'
import { INK, ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A bathroom scale seen from the front and above: a rounded slab, two footpads and the dial.
export function Scale({ size }: ObjectProps) {
  const { fill, defs } = useArt(['steel', 'navy', 'cyan', 'rose'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="88" rx="34" ry="4" fill={SHADOW} opacity={0.16} />
      <Rect x="10" y="22" width="76" height="62" rx="18" fill={fill('navy')} />
      <Rect x="10" y="18" width="76" height="62" rx="18" fill={fill('steel')} />
      <Rect x="19" y="52" width="23" height="20" rx="8" fill={fill('navy')} opacity={0.18} />
      <Rect x="54" y="52" width="23" height="20" rx="8" fill={fill('navy')} opacity={0.18} />
      <Rect x="24" y="26" width="48" height="22" rx="11" fill="#EAF6FF" />
      <Path d="M32 42 A16 16 0 0 1 64 42" fill="none" stroke={fill('cyan')} strokeWidth={5} strokeLinecap="round" />
      <Path d="M48 42 L55 33" stroke={fill('rose')} strokeWidth={3} strokeLinecap="round" />
      <Circle cx="48" cy="42" r="3" fill={INK} opacity={0.55} />
      <Rect x="16" y="24" width="3" height="30" rx="1.5" fill="#fff" opacity={0.55} />
    </ObjectFrame>
  )
}
