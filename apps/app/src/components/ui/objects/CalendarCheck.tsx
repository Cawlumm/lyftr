import { Circle, Ellipse, G, Path, Rect } from 'react-native-svg'
import { INK, ObjectFrame, SHADOW, useArt, type ObjectProps } from './art'

export function CalendarCheck({ size }: ObjectProps) {
  const { fill, defs } = useArt(['rose', 'cyan'])
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="86" rx="30" ry="4" fill={SHADOW} opacity={0.16} />
      <Rect x="12" y="16" width="72" height="66" rx="14" fill="#FFFFFF" />
      <Path d="M12 30 C12 22 18 16 26 16 L70 16 C78 16 84 22 84 30 L84 36 L12 36 Z" fill={fill('rose')} />
      <Rect x="28" y="9" width="6" height="14" rx="3" fill="#D4528A" />
      <Rect x="62" y="9" width="6" height="14" rx="3" fill="#D4528A" />
      <G fill="#D6DEEB">
        <Circle cx="28" cy="48" r="3.5" />
        <Circle cx="48" cy="48" r="3.5" />
        <Circle cx="68" cy="48" r="3.5" />
        <Circle cx="28" cy="62" r="3.5" />
        <Circle cx="68" cy="62" r="3.5" />
      </G>
      <Circle cx="48" cy="62" r="9" fill={fill('cyan')} />
      <Path d="M43.5 62 L46.8 65.4 L52.8 58.8" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </ObjectFrame>
  )
}
