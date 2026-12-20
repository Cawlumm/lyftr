import { Ellipse, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function Bench({ size }: ObjectProps) {
  const { fill, defs } = useArt(['rose', 'navy', 'steel', 'sky'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="36" ry="4" fill={SHADOW} opacity={0.16} />
      <Rect x="14" y="34" width="8" height="50" rx="4" fill={fill('navy')} />
      <Rect x="74" y="34" width="8" height="50" rx="4" fill={fill('navy')} />
      <Rect x="10" y="80" width="16" height="6" rx="3" fill={fill('navy')} />
      <Rect x="70" y="80" width="16" height="6" rx="3" fill={fill('navy')} />
      <Rect x="14" y="34" width="14" height="5" rx="2.5" fill="#B4C3D9" />
      <Rect x="68" y="34" width="14" height="5" rx="2.5" fill="#B4C3D9" />
      <Rect x="6" y="26" width="84" height="6" rx="3" fill={fill('steel')} />
      <Rect x="2" y="14" width="10" height="30" rx="5" fill={fill('sky')} />
      <Rect x="84" y="14" width="10" height="30" rx="5" fill={fill('sky')} />
      <Rect x="30" y="60" width="36" height="14" rx="7" fill={fill('rose')} />
      <Rect x="44" y="72" width="8" height="12" rx="3" fill={fill('navy')} />
      <Rect x="30" y="82" width="36" height="5" rx="2.5" fill={fill('navy')} />
      <Rect x="34" y="62" width="22" height="3.5" rx="1.75" fill="#fff" opacity={0.6} />
      <Rect x="4" y="17" width="3" height="22" rx="1.5" fill="#fff" opacity={0.4} />
    </ObjectFrame>
  )
}
