import { Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// The catch-all: a plain gear case, so a piece of kit with no object of its own still has one.
export function UtilityCase({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['navy', 'steel', 'cyan'])
  const deep = stops.navy[2]
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="34" ry="4" fill={SHADOW} opacity={0.16} />
      <Path d="M34 32 L34 24 A6 6 0 0 1 40 18 L56 18 A6 6 0 0 1 62 24 L62 32" fill="none" stroke={fill('steel')} strokeWidth={6} strokeLinecap="round" />
      <Rect x="10" y="30" width="76" height="52" rx="12" fill={fill('navy')} />
      <Rect x="10" y="48" width="76" height="5" fill={deep} opacity={0.5} />
      <Rect x="38" y="42" width="20" height="18" rx="5" fill={fill('steel')} />
      <Rect x="43" y="47" width="10" height="8" rx="3" fill={fill('cyan')} />
      <Rect x="16" y="35" width="3" height="12" rx="1.5" fill="#fff" opacity={0.4} />
    </ObjectFrame>
  )
}
