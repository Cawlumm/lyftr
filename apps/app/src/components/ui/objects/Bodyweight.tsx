import { Circle, Ellipse, Path, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function Bodyweight({ size }: ObjectProps) {
  const { fill, defs, stops } = useArt(['steel', 'sky', 'peach', 'navy'])
  const [, limb, limbDeep] = stops.peach
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="90" rx="30" ry="4" fill={SHADOW} opacity={0.16} />
      <Rect x="6" y="22" width="84" height="7" rx="3.5" fill={fill('steel')} />
      <Rect x="8" y="10" width="8" height="30" rx="4" fill={fill('navy')} />
      <Rect x="80" y="10" width="8" height="30" rx="4" fill={fill('navy')} />
      <Path d="M30 26 C24 38 26 46 38 52" fill="none" stroke={limbDeep} strokeWidth={9} strokeLinecap="round" />
      <Path d="M66 26 C72 38 70 46 58 52" fill="none" stroke={limbDeep} strokeWidth={9} strokeLinecap="round" />
      <Path d="M30 26 C24 38 26 46 38 52" fill="none" stroke={limb} strokeWidth={5.5} strokeLinecap="round" />
      <Path d="M66 26 C72 38 70 46 58 52" fill="none" stroke={limb} strokeWidth={5.5} strokeLinecap="round" />
      <Circle cx="30" cy="25" r="5.5" fill={fill('peach')} />
      <Circle cx="66" cy="25" r="5.5" fill={fill('peach')} />
      <Circle cx="48" cy="21" r="10" fill={fill('peach')} />
      <Rect x="34" y="44" width="28" height="30" rx="12" fill={fill('sky')} />
      <Path d="M40 72 C38 80 38 84 40 88 M56 72 C58 80 58 84 56 88" fill="none" stroke="#233A66" strokeWidth={8} strokeLinecap="round" />
      <Rect x="39" y="48" width="4" height="16" rx="2" fill="#fff" opacity={0.5} />
    </ObjectFrame>
  )
}
