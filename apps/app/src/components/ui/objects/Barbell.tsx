import { Ellipse, G, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

// Symmetric about x=48. Outward from the bar: collar, the big plate, the smaller plate, then the
// sleeve end of the bar sticking out past them. The right side is the left mirrored; the rim
// light is drawn after, on the left edge of every plate (light from the top left).
export function Barbell({ size }: ObjectProps) {
  const { fill, defs } = useArt(['steel', 'sky', 'navy'])
  const half = (
    <>
      <Rect x="4" y="44" width="25" height="8" rx="4" fill={fill('steel')} />
      <Rect x="26" y="37" width="4" height="22" rx="2" fill={fill('steel')} />
      <Rect x="16" y="17" width="10" height="62" rx="5" fill={fill('navy')} />
      <Rect x="9" y="28" width="8" height="40" rx="4" fill={fill('sky')} />
    </>
  )
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="87" rx="36" ry="4" fill={SHADOW} opacity={0.16} />
      <G transform="rotate(-10 48 48)">
        <Rect x="26" y="45" width="44" height="6" rx="3" fill={fill('steel')} />
        {half}
        <G transform="translate(96 0) scale(-1 1)">{half}</G>
        <Rect x="17.5" y="21" width="2.5" height="30" rx="1.25" fill="#fff" opacity={0.35} />
        <Rect x="10.5" y="32" width="2" height="18" rx="1" fill="#fff" opacity={0.5} />
        <Rect x="69.5" y="21" width="2.5" height="30" rx="1.25" fill="#fff" opacity={0.35} />
        <Rect x="62.5" y="32" width="2" height="18" rx="1" fill="#fff" opacity={0.5} />
      </G>
    </ObjectFrame>
  )
}
