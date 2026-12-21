import { Ellipse, G, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// A curl bar: the same plates as the barbell, a shorter bar with the W bend in the middle.
export function EzBar({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['steel', 'navy', 'sky'])
  const [light, mid, deep] = stops.steel
  const half = (
    <>
      <Rect x="10" y="45" width="24" height="7" rx="3.5" fill={fill('steel')} />
      <Rect x="30" y="38" width="4" height="21" rx="2" fill={fill('steel')} />
      <Rect x="20" y="26" width="10" height="46" rx="5" fill={fill('navy')} />
      <Rect x="14" y="34" width="7" height="30" rx="3.5" fill={fill('sky')} />
    </>
  )
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="85" rx="34" ry="4" fill={SHADOW} opacity={0.16} />
      <G transform="rotate(-8 48 48)">
        <Path d="M32 48 L40 48 L46 42 L52 54 L58 42 L64 48 L66 48" fill="none" stroke={deep} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M32 48 L40 48 L46 42 L52 54 L58 42 L64 48 L66 48" fill="none" stroke={mid} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M33 47 L40 47 L46 41" fill="none" stroke={light} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        {half}
        <G transform="translate(96 0) scale(-1 1)">{half}</G>
        <Rect x="21.5" y="30" width="2.5" height="22" rx="1.25" fill="#fff" opacity={0.35} />
        <Rect x="15.5" y="38" width="2" height="14" rx="1" fill="#fff" opacity={0.5} />
        <Rect x="65.5" y="30" width="2.5" height="22" rx="1.25" fill="#fff" opacity={0.35} />
        <Rect x="59.5" y="38" width="2" height="14" rx="1" fill="#fff" opacity={0.5} />
      </G>
    </ObjectFrame>
  )
}
