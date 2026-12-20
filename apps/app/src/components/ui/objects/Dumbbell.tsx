import { Ellipse, G, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function Dumbbell({ size }: ObjectProps) {
  const { fill, defs } = useArt(['steel', 'peach'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="26" ry="4" fill={SHADOW} opacity={0.16} />
      <G rotation={-18} origin="48, 48">
        <Rect x="29" y="43" width="38" height="10" rx="5" fill={fill('steel')} />
        <Rect x="11" y="28" width="18" height="40" rx="8" fill={fill('peach')} />
        <Rect x="19" y="23" width="12" height="50" rx="6" fill={fill('peach')} />
        <Rect x="67" y="28" width="18" height="40" rx="8" fill={fill('peach')} />
        <Rect x="65" y="23" width="12" height="50" rx="6" fill={fill('peach')} />
        <Rect x="22" y="30" width="3" height="26" rx="1.5" fill="#fff" opacity={0.5} />
        <Rect x="68" y="30" width="3" height="26" rx="1.5" fill="#fff" opacity={0.5} />
      </G>
    </ObjectFrame>
  )
}

// The same dumbbell in navy plates with a sky stripe: the heavier look for the strength goal.
export function DumbbellHeavy({ size }: ObjectProps) {
  const { fill, defs } = useArt(['steel', 'navy', 'sky'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="30" ry="4" fill={SHADOW} opacity={0.16} />
      <G rotation={-18} origin="48, 48">
        <Rect x="28" y="43" width="40" height="10" rx="5" fill={fill('steel')} />
        <Rect x="8" y="25" width="20" height="46" rx="9" fill={fill('navy')} />
        <Rect x="18" y="19" width="13" height="58" rx="6.5" fill={fill('navy')} />
        <Rect x="68" y="25" width="20" height="46" rx="9" fill={fill('navy')} />
        <Rect x="65" y="19" width="13" height="58" rx="6.5" fill={fill('navy')} />
        <Rect x="21" y="30" width="4" height="30" rx="2" fill={fill('sky')} />
        <Rect x="71" y="30" width="4" height="30" rx="2" fill={fill('sky')} />
        <Rect x="11" y="30" width="3" height="26" rx="1.5" fill="#fff" opacity={0.35} />
        <Rect x="73" y="30" width="3" height="26" rx="1.5" fill="#fff" opacity={0.35} />
      </G>
    </ObjectFrame>
  )
}
