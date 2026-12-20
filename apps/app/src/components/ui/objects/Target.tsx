import { Circle, Ellipse, Path } from 'react-native-svg'
import { INK, ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function Target({ size }: ObjectProps) {
  const { fill, defs } = useArt(['cyan', 'navy', 'gold', 'rose'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="28" ry="4" fill={SHADOW} opacity={0.16} />
      <Circle cx="46" cy="48" r="36" fill={fill('navy')} />
      <Circle cx="46" cy="48" r="26" fill="#EAF6FF" />
      <Circle cx="46" cy="48" r="17" fill={fill('cyan')} />
      <Circle cx="46" cy="48" r="8" fill={fill('gold')} />
      <Path d="M46 48 L80 14" stroke="#7388A8" strokeWidth={3.5} strokeLinecap="round" />
      <Path d="M74 10 L86 10 L86 22 L82 18 L78 14 Z" fill="#FF8FB4" />
      <Circle cx="46" cy="48" r="2" fill={INK} opacity={0.35} />
    </ObjectFrame>
  )
}
