import { Ellipse, G, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function Barbell({ size }: ObjectProps) {
  const { fill, defs } = useArt(['steel', 'sky', 'navy'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="34" ry="4" fill={SHADOW} opacity={0.16} />
      <G rotation={-8} origin="48, 48">
        <Rect x="6" y="45" width="84" height="7" rx="3.5" fill={fill('steel')} />
        <Rect x="14" y="20" width="11" height="56" rx="5.5" fill={fill('navy')} />
        <Rect x="26" y="27" width="9" height="42" rx="4.5" fill={fill('sky')} />
        <Rect x="71" y="20" width="11" height="56" rx="5.5" fill={fill('navy')} />
        <Rect x="61" y="27" width="9" height="42" rx="4.5" fill={fill('sky')} />
        <Rect x="16" y="24" width="3" height="32" rx="1.5" fill="#fff" opacity={0.35} />
        <Rect x="73" y="24" width="3" height="32" rx="1.5" fill="#fff" opacity={0.35} />
      </G>
    </ObjectFrame>
  )
}
