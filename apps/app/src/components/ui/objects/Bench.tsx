import { Ellipse, G, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// An incline bench from the side: padded seat and back on a navy frame.
export function Bench({ size }: ObjectProps) {
  const { fill, defs } = useArt(['rose', 'navy', 'steel'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="87" rx="38" ry="4" fill={SHADOW} opacity={0.16} />
      <Rect x="10" y="80" width="28" height="7" rx="3.5" fill={fill('navy')} />
      <Rect x="58" y="80" width="28" height="7" rx="3.5" fill={fill('navy')} />
      <Rect x="20" y="56" width="7" height="26" rx="3.5" fill={fill('navy')} />
      <Rect x="68" y="58" width="7" height="24" rx="3.5" fill={fill('navy')} />
      <Path d="M24 60 L38 38" stroke={fill('steel')} strokeWidth={5} strokeLinecap="round" />
      <Rect x="20" y="54" width="62" height="6" rx="3" fill={fill('steel')} />
      <Rect x="44" y="40" width="40" height="15" rx="7.5" fill={fill('rose')} />
      <G transform="rotate(38 44 47)">
        <Rect x="6" y="40" width="42" height="15" rx="7.5" fill={fill('rose')} />
        <Rect x="12" y="43" width="26" height="3" rx="1.5" fill="#fff" opacity={0.55} />
      </G>
      <Rect x="52" y="43" width="22" height="3" rx="1.5" fill="#fff" opacity={0.55} />
    </ObjectFrame>
  )
}
