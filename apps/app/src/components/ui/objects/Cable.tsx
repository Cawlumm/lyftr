import { Circle, Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// No source art for a cable station: drawn in the kit's own palette and shapes (our proposal).
export function Cable({ size }: ObjectProps) {
  const { fill, defs } = useArt(['navy', 'steel', 'cyan', 'peach'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="88" rx="28" ry="4" fill={SHADOW} opacity={0.16} />
      <Rect x="14" y="8" width="14" height="78" rx="5" fill={fill('navy')} />
      <Rect x="31" y="8" width="8" height="78" rx="4" fill={fill('steel')} />
      <Rect x="10" y="80" width="30" height="6" rx="3" fill={fill('navy')} />
      <Rect x="16" y="30" width="10" height="9" rx="2" fill={fill('cyan')} />
      <Rect x="16" y="42" width="10" height="9" rx="2" fill={fill('cyan')} />
      <Rect x="16" y="54" width="10" height="9" rx="2" fill={fill('cyan')} />
      <Circle cx="35" cy="14" r="8" fill={fill('steel')} />
      <Circle cx="35" cy="14" r="3" fill="#7388A8" />
      <Path d="M43 14 C70 14 78 30 74 52" fill="none" stroke="#7388A8" strokeWidth={3} strokeLinecap="round" />
      <Rect x="64" y="50" width="22" height="9" rx="4.5" fill={fill('peach')} />
      <Rect x="67" y="52" width="11" height="2.5" rx="1.25" fill="#fff" opacity={0.55} />
    </ObjectFrame>
  )
}
